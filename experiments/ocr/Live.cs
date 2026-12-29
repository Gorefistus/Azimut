using System;
using System.Diagnostics;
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
    static object Recognize(OcrEngine engine, SoftwareBitmap frame)
    {
        int w = frame.PixelWidth, h = frame.PixelHeight;
        byte[] buffer = new byte[checked(w * h * 4)];
        frame.CopyToBuffer(buffer.AsBuffer());
        var pin = GCHandle.Alloc(buffer, GCHandleType.Pinned);
        try {
            using (var original = new Bitmap(w, h, w * 4, PixelFormat.Format32bppRgb, pin.AddrOfPinnedObject()))
            using (var preview = new Bitmap(original, 800, Math.Max(1, h * 800 / w)))
            using (var jpeg = new MemoryStream())
            using (var bmp = new MemoryStream()) {
                preview.Save(jpeg, ImageFormat.Jpeg);
                original.Save(bmp, ImageFormat.Bmp);
                bmp.Position = 0;
                using (var stream = bmp.AsRandomAccessStream()) {
                    var decoder = BitmapDecoder.CreateAsync(stream).AsTask().GetAwaiter().GetResult();
                    string text;
                    var header = ReadScreen.Read(engine, decoder, "header", out text);
                    object full = null, panel = null, hud = null;
                    if (Regex.IsMatch(text, @"рейд|реид|окончен|завершени|статистик|убийств|убитых|raid|ended|kill list|terminat|statistics", RegexOptions.IgnoreCase)) {
                        full = ReadScreen.Read(engine, decoder, "full", out text);
                        panel = ReadScreen.Read(engine, decoder, "panel", out text);
                    } else {
                        hud = ReadScreen.Read(engine, decoder, "hud", out text);
                    }
                    return new {state="live", width=w, height=h, image=Convert.ToBase64String(jpeg.ToArray()), header, hud, full, panel};
                }
            }
        } finally { pin.Free(); }
    }

    public static int Run(string language)
    {
        var json = new JavaScriptSerializer();
        GameCapture capture = null;
        try {
            var engine = OcrEngine.TryCreateFromLanguage(new Language(language));
            if (engine == null) throw new Exception("Missing Windows OCR language: " + language);
            // Requests arrive on stdin. EOF also stops capture when the parent exits.
            while (Console.ReadLine() != null) {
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
                    if (capture == null) capture = new GameCapture(window);
                    using (var frame = capture.Next()) {
                        if (frame == null) Console.WriteLine(json.Serialize(new {state="no-frame"}));
                        else Console.WriteLine(json.Serialize(Recognize(engine, frame)));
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
