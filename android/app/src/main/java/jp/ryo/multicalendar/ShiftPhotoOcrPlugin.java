package jp.ryo.multicalendar;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 勤務表写真(本人行だけに切り出し済みの PNG)を端末内で文字認識する。
 * 画像は保存・送信・ログ出力・保持をせず、1 回の呼出しの間だけメモリ上で扱う。
 * ML Kit の日本語モデルは Google Play 開発者サービス側(非同梱)で、起動時のプリロードは行わない。
 */
@CapacitorPlugin(name = "ShiftPhotoOcr")
public class ShiftPhotoOcrPlugin extends Plugin {
    private static final int MAX_COMPRESSED_BYTES = 2 * 1024 * 1024;
    // Base64 は 4/3 倍に膨らむため、デコード前の文字数上限を先に見る(改行等の余裕は持たせない)。
    private static final int MAX_BASE64_CHARS = ((MAX_COMPRESSED_BYTES + 2) / 3) * 4;
    private static final int MAX_SIDE = 2048;
    private static final long MAX_PIXELS = 1_048_576L;
    private static final byte[] PNG_SIGNATURE = {
        (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A
    };

    // 認識は直列に 1 件ずつ実行し、リソースを呼出しごとに解放する。
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void recognize(PluginCall call) {
        String image = call.getString("image");
        if (image == null || image.isEmpty() || image.length() > MAX_BASE64_CHARS) {
            call.reject("画像の指定が不正です。", "invalid-arguments");
            return;
        }
        executor.execute(() -> run(call, image));
    }

    private void run(PluginCall call, String base64) {
        Bitmap bitmap = null;
        TextRecognizer recognizer = null;
        try {
            byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.NO_WRAP);
            } catch (IllegalArgumentException e) {
                call.reject("画像の指定が不正です。", "invalid-arguments");
                return;
            }
            if (bytes.length == 0 || bytes.length > MAX_COMPRESSED_BYTES || !isPng(bytes)) {
                call.reject("画像の指定が不正です。", "invalid-arguments");
                return;
            }
            // デコード前に寸法だけ読み、上限を超える画像は展開しない。
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (!withinLimits(bounds.outWidth, bounds.outHeight)) {
                call.reject("画像の大きさが上限を超えています。", "invalid-arguments");
                return;
            }
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            // デコード後にも実寸を再検証する。
            if (bitmap == null || !withinLimits(bitmap.getWidth(), bitmap.getHeight())) {
                call.reject("画像を読み取れません。", "invalid-arguments");
                return;
            }
            final int width = bitmap.getWidth();
            final int height = bitmap.getHeight();
            recognizer = TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build());
            Text result = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)));
            JSArray tokens = new JSArray();
            for (Text.TextBlock block : result.getTextBlocks()) {
                for (Text.Line line : block.getLines()) {
                    for (Text.Element element : line.getElements()) {
                        Rect box = element.getBoundingBox();
                        String text = element.getText();
                        // 位置が不明な語は除外する。
                        if (box == null || text == null || text.isEmpty()) continue;
                        JSObject token = new JSObject();
                        token.put("text", text);
                        token.put("x", clamp(box.left / (double) width));
                        token.put("y", clamp(box.top / (double) height));
                        token.put("width", clamp(box.width() / (double) width));
                        token.put("height", clamp(box.height() / (double) height));
                        tokens.put(token);
                    }
                }
            }
            JSObject out = new JSObject();
            out.put("tokens", tokens);
            call.resolve(out);
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            // モデル未取得・オフラインは JS が手入力へ退避できるよう型付きで返す(内容はログに出さない)。
            call.reject("文字認識を利用できません。", isModelUnavailable(e) ? "model-unavailable" : "recognition-failed");
        } catch (OutOfMemoryError e) {
            call.reject("文字認識に失敗しました。", "recognition-failed");
        } finally {
            if (recognizer != null) recognizer.close();
            if (bitmap != null) bitmap.recycle();
        }
    }

    private static boolean isModelUnavailable(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof MlKitException) {
                int code = ((MlKitException) t).getErrorCode();
                if (code == MlKitException.UNAVAILABLE || code == MlKitException.NETWORK_ISSUE) return true;
            }
        }
        return false;
    }

    private static boolean isPng(byte[] bytes) {
        if (bytes.length < PNG_SIGNATURE.length) return false;
        for (int i = 0; i < PNG_SIGNATURE.length; i++) {
            if (bytes[i] != PNG_SIGNATURE[i]) return false;
        }
        return true;
    }

    private static boolean withinLimits(int w, int h) {
        return w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE && (long) w * h <= MAX_PIXELS;
    }

    private static double clamp(double v) {
        return Math.max(0.0, Math.min(1.0, v));
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdown();
    }
}
