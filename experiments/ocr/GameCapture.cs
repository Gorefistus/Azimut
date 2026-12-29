using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading;
using Windows.Graphics;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;

// Windows Graphics Capture, bound to one HWND. Never fall back to a monitor.
sealed class GameCapture : IDisposable
{
    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IGraphicsCaptureItemInterop
    {
        IntPtr CreateForWindow(IntPtr window, ref Guid iid);
    }

    [DllImport("d3d11.dll")]
    static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software, uint flags,
        IntPtr levels, int count, uint sdkVersion, out IntPtr device, out int feature, out IntPtr context);
    [DllImport("d3d11.dll")]
    static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr device);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr window, out uint affinity);

    internal static bool MayCapture(IntPtr window)
    {
        uint affinity;
        return GetWindowDisplayAffinity(window, out affinity) && affinity == 0;
    }

    static IDirect3DDevice CreateDevice()
    {
        IntPtr native, context, dxgi = IntPtr.Zero, device = IntPtr.Zero;
        int feature;
        Marshal.ThrowExceptionForHR(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero,
            0, 7, out native, out feature, out context));
        try {
            var id = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(native, ref id, out dxgi));
            Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out device));
            return (IDirect3DDevice)Marshal.GetObjectForIUnknown(device);
        } finally {
            if (device != IntPtr.Zero) Marshal.Release(device);
            if (dxgi != IntPtr.Zero) Marshal.Release(dxgi);
            Marshal.Release(context);
            Marshal.Release(native);
        }
    }

    IDirect3DDevice device;
    Direct3D11CaptureFramePool pool;
    GraphicsCaptureSession session;
    GraphicsCaptureItem item;
    SizeInt32 size;
    volatile bool closed;
    const DirectXPixelFormat Format = DirectXPixelFormat.B8G8R8A8UIntNormalized;
    public readonly IntPtr Window;
    public bool Closed { get { return closed; } }

    public static IntPtr Find(out string state)
    {
        state = "waiting";
        foreach (var process in Process.GetProcessesByName("EscapeFromTarkov")) {
            using (process) {
                var window = process.MainWindowHandle;
                int pid;
                if (window == IntPtr.Zero || !IsWindowVisible(window) ||
                    GetWindowThreadProcessId(window, out pid) == 0 || process.Id != pid) continue;
                if (IsIconic(window)) { state = "minimized"; continue; }
                if (!MayCapture(window)) { state = "protected"; continue; }
                return window;
            }
        }
        return IntPtr.Zero;
    }

    public GameCapture(IntPtr window)
    {
        Window = window;
        if (!GraphicsCaptureSession.IsSupported()) throw new NotSupportedException("Windows Graphics Capture unavailable");
        var factory = (IGraphicsCaptureItemInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
        var guid = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
        var ptr = factory.CreateForWindow(window, ref guid);
        try { item = (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(ptr); }
        finally { Marshal.Release(ptr); }
        try {
            item.Closed += OnClosed;
            size = item.Size;
            device = CreateDevice();
            pool = Direct3D11CaptureFramePool.CreateFreeThreaded(device, Format, 2, size);
            session = pool.CreateCaptureSession(item);
            session.IsCursorCaptureEnabled = false;
            session.StartCapture();
        } catch { Dispose(); throw; }
    }

    void OnClosed(GraphicsCaptureItem sender, object args) { closed = true; }

    public SoftwareBitmap Next()
    {
        var clock = Stopwatch.StartNew();
        while (!closed && clock.ElapsedMilliseconds < 1200) {
            using (var frame = pool.TryGetNextFrame()) {
                if (frame == null) { Thread.Sleep(20); continue; }
                var next = frame.ContentSize;
                if (next.Width < 1 || next.Height < 1) return null;
                if (next.Width == size.Width && next.Height == size.Height)
                    return SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface).AsTask().GetAwaiter().GetResult();
                size = next;
            }
            pool.Recreate(device, Format, 2, size);
        }
        return null;
    }

    public void Dispose()
    {
        if (item != null) item.Closed -= OnClosed;
        if (session != null) session.Dispose();
        if (pool != null) pool.Dispose();
        if (device != null) device.Dispose();
    }
}

// The portable build has no graphicsCaptureWithoutBorder package capability.
// For foreground OCR copy only the fully visible physical client rectangle.
// WGC is a separate, explicitly selected mode, never a silent fallback.
static class ForegroundCapture
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect
    {
        public int Left, Top, Right, Bottom;
        public Rectangle Bounds { get { return Rectangle.FromLTRB(Left, Top, Right, Bottom); } }
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo
    {
        public int Size;
        public Rect Monitor, Work;
        public uint Flags;
    }

    delegate bool WindowVisitor(IntPtr window, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Rect bounds);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref Point origin);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor visitor, IntPtr param);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect bounds);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect value, int size);

    static bool Uncovered(IntPtr target, Rectangle area)
    {
        bool reached = false;
        // Check the Z order, including topmost windows that do not steal focus.
        EnumWindows(delegate(IntPtr other, IntPtr unused) {
            if (other == target) { reached = true; return false; }
            if (!IsWindowVisible(other) || IsIconic(other)) return true;
            int cloaked;
            if (DwmGetWindowAttribute(other, 14 /* DWMWA_CLOAKED */, out cloaked, 4) == 0 && cloaked != 0) return true;
            Rect bounds;
            if (DwmGetWindowAttribute(other, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, out bounds, 16) != 0 &&
                !GetWindowRect(other, out bounds)) return false;
            return bounds.Right <= bounds.Left || bounds.Bottom <= bounds.Top || !area.IntersectsWith(bounds.Bounds);
        }, IntPtr.Zero);
        return reached;
    }

    static bool Ready(IntPtr window, out Rectangle area, out string state)
    {
        area = Rectangle.Empty;
        state = "inactive";
        if (GetForegroundWindow() != window || !IsWindowVisible(window) || IsIconic(window)) return false;
        state = "protected";
        if (!GameCapture.MayCapture(window)) return false;
        state = "obscured";
        var origin = new Point();
        Rect client;
        if (!GetClientRect(window, out client) || !ClientToScreen(window, ref origin)) return false;
        area = new Rectangle(origin, client.Bounds.Size);
        var monitor = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
        if (area.Width < 1 || area.Height < 1 || !GetMonitorInfo(MonitorFromWindow(window, 0), ref monitor) ||
            !monitor.Monitor.Bounds.Contains(area)) return false;
        return Uncovered(window, area);
    }

    public static Bitmap Next(IntPtr window, out string state)
    {
        // Mixed DPI displays can otherwise produce a rectangle on another screen.
        IntPtr old = SetThreadDpiAwarenessContext(new IntPtr(-4)); // PER_MONITOR_AWARE_V2
        if (old == IntPtr.Zero) throw new InvalidOperationException("Failed to select physical screen coordinates");
        Bitmap frame = null;
        try {
            Rectangle before, after;
            if (!Ready(window, out before, out state)) return null;
            frame = new Bitmap(before.Width, before.Height, PixelFormat.Format32bppRgb);
            using (var graphics = Graphics.FromImage(frame))
                graphics.CopyFromScreen(before.Location, Point.Empty, before.Size, CopyPixelOperation.SourceCopy);
            // Discard the frame if a popup or focus/size change interrupted the copy.
            if (!Ready(window, out after, out state) || before != after) return null;
            var result = frame;
            frame = null;
            state = "live";
            return result;
        } finally {
            if (frame != null) frame.Dispose();
            SetThreadDpiAwarenessContext(old);
        }
    }
}
