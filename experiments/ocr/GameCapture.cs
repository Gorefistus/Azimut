using System;
using System.Diagnostics;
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
