using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Web.Script.Serialization;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

// Standalone Windows OCR probe. Never watches a folder or sends input to the game.
class ReadScreen
{
    public static object Read(OcrEngine engine, BitmapDecoder decoder, string mode, out string text)
    {
        bool panel = mode == "panel";
        bool hud = mode == "hud";
        bool header = mode == "header";
        uint maxEdge = Math.Max(decoder.PixelWidth, decoder.PixelHeight);
        double scale = Math.Min(3, Math.Min(3200, OcrEngine.MaxImageDimension) / (double)maxEdge);
        if (panel || hud) scale = Math.Min(hud ? 4 : 5, Math.Min(6000, 2 * OcrEngine.MaxImageDimension) / (double)maxEdge);
        var transform = new BitmapTransform {
            ScaledWidth = Math.Max(1, (uint)(scale * decoder.PixelWidth)),
            ScaledHeight = Math.Max(1, (uint)(scale * decoder.PixelHeight)),
            InterpolationMode = BitmapInterpolationMode.Cubic
        };
        uint width = transform.ScaledWidth, height = transform.ScaledHeight;
        if (header) {
            transform.Bounds = new BitmapBounds { X = width / 3, Y = 0, Width = width / 3, Height = height / 7 };
            width = transform.Bounds.Width;
            height = transform.Bounds.Height;
        } else if (panel || hud) {
            transform.Bounds = new BitmapBounds {
                X = hud ? 2 * width / 3 : width / 3,
                Y = hud ? 0 : height / 2, Width = width / 3, Height = hud ? height / 2 : height / 4
            };
            width = transform.Bounds.Width;
            height = transform.Bounds.Height;
        }
        var data = decoder.GetPixelDataAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore,
            transform, ExifOrientationMode.IgnoreExifOrientation, ColorManagementMode.DoNotColorManage)
            .AsTask().GetAwaiter().GetResult();
        var bgra = data.DetachPixelData();
        var pixels = new byte[bgra.Length / 4];
        // Invert the light HUD text and stretch low contrast on dark panels.
        for (int i = 0; i < pixels.Length; ++i) {
            int b = bgra[4*i], g = bgra[4*i+1], r = bgra[4*i+2];
            int value = 290 - (b + 2*g + r) / 2;
            if (panel) value = 2 * Math.Max(r, Math.Max(g, b)) - 40;
            if (hud) value = 255 - (b + 2*g + r) / 4;
            pixels[i] = (byte)Math.Max(0, Math.Min(255, value));
        }
        using (var bitmap = SoftwareBitmap.CreateCopyFromBuffer(pixels.AsBuffer(),
            BitmapPixelFormat.Gray8, (int)width, (int)height)) {
            var result = engine.RecognizeAsync(bitmap).AsTask().GetAwaiter().GetResult();
            var words = result.Lines.SelectMany(line => line.Words).Select(word => new {
                text = word.Text, x = word.BoundingRect.X, y = word.BoundingRect.Y,
                w = word.BoundingRect.Width, h = word.BoundingRect.Height
            }).ToArray();
            text = result.Text;
            return new { width, height, words };
        }
    }

    static int Main(string[] args)
    {
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        if (args.Length > 0 && args[0] == "--live") {
            var flags = args.Skip(2).ToArray();
            if (args.Length >= 2 && flags.All(s => s == "--wgc" || s == "--no-preview"))
                return Live.Run(args[1], flags.Contains("--wgc"), !flags.Contains("--no-preview"));
            Console.Error.WriteLine("Usage: ReadScreen.exe --live en-US|ru-RU [--wgc] [--no-preview]");
            return 2;
        }
        if (args.Length != 3 || !new[] { "full", "panel", "hud" }.Contains(args[2])) {
            Console.Error.WriteLine("Usage: ReadScreen.exe en-US|ru-RU screenshot full|panel|hud");
            return 2;
        }
        try {
            var engine = OcrEngine.TryCreateFromLanguage(new Language(args[0]));
            if (engine == null) throw new Exception("Missing Windows OCR language: " + args[0]);
            using (var file = File.OpenRead(args[1]))
            using (var stream = file.AsRandomAccessStream()) {
                var decoder = BitmapDecoder.CreateAsync(stream).AsTask().GetAwaiter().GetResult();
                string text;
                Console.WriteLine(new JavaScriptSerializer().Serialize(Read(engine, decoder, args[2], out text)));
            }
            return 0;
        } catch (Exception ex) {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
