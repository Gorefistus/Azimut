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
    static int Main(string[] args)
    {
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
                bool panel = args[2] == "panel";
                bool hud = args[2] == "hud";
                uint maxEdge = Math.Max(decoder.PixelWidth, decoder.PixelHeight);
                double scale = Math.Min(3, Math.Min(3200, OcrEngine.MaxImageDimension) / (double)maxEdge);
                if (panel || hud) scale = Math.Min(hud ? 4 : 5, Math.Min(6000, 2 * OcrEngine.MaxImageDimension) / (double)maxEdge);
                var transform = new BitmapTransform {
                    ScaledWidth = Math.Max(1, (uint)(scale * decoder.PixelWidth)),
                    ScaledHeight = Math.Max(1, (uint)(scale * decoder.PixelHeight)),
                    InterpolationMode = BitmapInterpolationMode.Cubic
                };
                uint width = transform.ScaledWidth, height = transform.ScaledHeight;
                if (panel || hud) {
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
                    Console.OutputEncoding = new System.Text.UTF8Encoding(false);
                    Console.WriteLine(new JavaScriptSerializer().Serialize(new {
                        width, height, words
                    }));
                }
            }
            return 0;
        } catch (Exception ex) {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
