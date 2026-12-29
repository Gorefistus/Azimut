using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

static class Live
{
    static object Recognize(OcrEngine engine, SoftwareBitmap frame, bool withPreview, bool results)
    {
        int w = frame.PixelWidth, h = frame.PixelHeight;
        byte[] buffer = new byte[checked(w * h * 4)];
        frame.CopyToBuffer(buffer.AsBuffer());
        var pin = GCHandle.Alloc(buffer, GCHandleType.Pinned);
        try {
            using (var original = new Bitmap(w, h, w * 4, PixelFormat.Format32bppRgb, pin.AddrOfPinnedObject()))
                return Recognize(engine, original, withPreview, results);
        } finally { pin.Free(); }
    }

    static string Preview(Bitmap original)
    {
        using (var preview = new Bitmap(original, 800, Math.Max(1, original.Height * 800 / original.Width)))
        using (var jpeg = new MemoryStream()) {
            preview.Save(jpeg, ImageFormat.Jpeg);
            return Convert.ToBase64String(jpeg.ToArray());
        }
    }

    static object Recognize(OcrEngine engine, Bitmap original, bool withPreview, bool results)
    {
        using (var bmp = new MemoryStream()) {
            original.Save(bmp, ImageFormat.Bmp);
            bmp.Position = 0;
            using (var stream = bmp.AsRandomAccessStream()) {
                var decoder = BitmapDecoder.CreateAsync(stream).AsTask().GetAwaiter().GetResult();
                string text;
                var header = ReadScreen.Read(engine, decoder, "header", out text);
                object full = null, panel = null, hud = null;
                // After a logged raid end the badge can appear before the header is readable.
                if (results || Regex.IsMatch(text, @"рейд|реид|окончен|завершени|статистик|убийств|убитых|raid|ended|kill list|terminat|statistics", RegexOptions.IgnoreCase)) {
                    full = ReadScreen.Read(engine, decoder, "full", out text);
                    panel = ReadScreen.Read(engine, decoder, "panel", out text);
                } else {
                    hud = ReadScreen.Read(engine, decoder, "hud", out text);
                }
                return new {state="live", width=original.Width, height=original.Height, results,
                    image=withPreview ? Preview(original) : null, header, hud, full, panel};
            }
        }
    }

    public static int Run(string language, bool background, bool withPreview)
    {
        var json = new JavaScriptSerializer();
        GameCapture capture = null;
        try {
            var engine = OcrEngine.TryCreateFromLanguage(new Language(language));
            if (engine == null) throw new Exception("Missing Windows OCR language: " + language);
            // Requests arrive on stdin. EOF also stops capture when the parent exits.
            string request;
            while ((request = Console.ReadLine()) != null) {
                bool results = request == "results";
                try {
                    string state;
                    var window = GameCapture.Find(out state);
                    if (capture != null && (capture.Window != window || capture.Closed)) {
                        capture.Dispose();
                        capture = null;
                    }
                    if (window == IntPtr.Zero) {
                        Console.WriteLine(json.Serialize(new {state}));
                        continue;
                    }
                    if (!background) {
                        using (var screen = ForegroundCapture.Next(window, out state)) {
                            if (screen == null) Console.WriteLine(json.Serialize(new {state}));
                            else Console.WriteLine(json.Serialize(Recognize(engine, screen, withPreview, results)));
                        }
                        continue;
                    }
                    if (capture == null) capture = new GameCapture(window);
                    using (var frame = capture.Next()) {
                        if (frame == null) Console.WriteLine(json.Serialize(new {state="no-frame"}));
                        else Console.WriteLine(json.Serialize(Recognize(engine, frame, withPreview, results)));
                    }
                } catch (Exception ex) {
                    if (capture != null) capture.Dispose();
                    capture = null;
                    Console.WriteLine(json.Serialize(new {state="error", error=ex.Message, code=ex.HResult}));
                }
            }
            return 0;
        } catch (Exception ex) {
            Console.WriteLine(json.Serialize(new {state="error", error=ex.Message}));
            return 1;
        } finally {
            if (capture != null) capture.Dispose();
        }
    }
}
