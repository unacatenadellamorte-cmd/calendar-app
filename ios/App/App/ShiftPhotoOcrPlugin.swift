import Foundation
import Capacitor
import ImageIO
import UIKit
import Vision

/// 勤務表写真(本人行だけに切り出し済みの PNG)を端末内で文字認識する(Apple Vision)。
/// 画像は保存・送信・ログ出力・保持をせず、1 回の呼出しの間だけメモリ上で扱う。
@objc(ShiftPhotoOcrPlugin)
public class ShiftPhotoOcrPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShiftPhotoOcrPlugin"
    public let jsName = "ShiftPhotoOcr"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise)
    ]

    private static let maxCompressedBytes = 2 * 1024 * 1024
    // Base64 は 4/3 倍に膨らむため、デコード前の文字数上限を先に見る。
    private static let maxBase64Chars = ((maxCompressedBytes + 2) / 3) * 4
    private static let maxSide = 2048
    private static let maxPixels = 1_048_576
    private static let pngSignature: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]

    // 認識は直列に 1 件ずつ実行する。
    private let queue = DispatchQueue(label: "jp.ryo.multicalendar.shift-photo-ocr")

    @objc func recognize(_ call: CAPPluginCall) {
        guard let base64 = call.getString("image"),
              !base64.isEmpty, base64.count <= ShiftPhotoOcrPlugin.maxBase64Chars else {
            call.reject("画像の指定が不正です。", "invalid-arguments")
            return
        }
        queue.async {
            // autoreleasepool で画像・認識結果を呼出しごとに解放する。
            autoreleasepool { self.run(call, base64: base64) }
        }
    }

    private func run(_ call: CAPPluginCall, base64: String) {
        guard let data = Data(base64Encoded: base64),
              !data.isEmpty, data.count <= ShiftPhotoOcrPlugin.maxCompressedBytes,
              Array(data.prefix(8)) == ShiftPhotoOcrPlugin.pngSignature else {
            call.reject("画像の指定が不正です。", "invalid-arguments")
            return
        }
        // デコード前に寸法だけ読み、上限を超える画像は展開しない。
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int,
              let h = props[kCGImagePropertyPixelHeight] as? Int,
              ShiftPhotoOcrPlugin.withinLimits(w, h) else {
            call.reject("画像の大きさが上限を超えているか、読み取れません。", "invalid-arguments")
            return
        }
        // デコード後にも実寸を再検証する。
        guard let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil),
              ShiftPhotoOcrPlugin.withinLimits(cgImage.width, cgImage.height) else {
            call.reject("画像を読み取れません。", "invalid-arguments")
            return
        }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        // 日本語と英語。言語補正は勤務記号を別語へ直すため無効にする。
        request.recognitionLanguages = ["ja-JP", "en-US"]
        request.usesLanguageCorrection = false
        if #available(iOS 16.0, *) {
            request.revision = VNRecognizeTextRequestRevision3
            let supported = (try? request.supportedRecognitionLanguages()) ?? []
            if !supported.contains(where: { $0.hasPrefix("ja") }) {
                call.reject("日本語の文字認識を利用できません。", "model-unavailable")
                return
            }
        } else {
            // iOS 15 以下の Vision は日本語非対応。JS が手入力へ退避する。
            call.reject("日本語の文字認識を利用できません。", "model-unavailable")
            return
        }

        do {
            try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
        } catch {
            call.reject("文字認識に失敗しました。", "recognition-failed")
            return
        }

        var tokens: [[String: Any]] = []
        for observation in request.results ?? [] {
            guard let candidate = observation.topCandidates(1).first else { continue }
            let text = candidate.string
            var ranges: [Range<String.Index>] = []
            text.enumerateSubstrings(in: text.startIndex..<text.endIndex, options: .byWords) { _, r, _, _ in
                ranges.append(r)
            }
            // 単語に分かれない行は行全体を 1 語として扱う。
            if ranges.isEmpty, !text.isEmpty { ranges = [text.startIndex..<text.endIndex] }
            for range in ranges {
                // 位置が不明な語は除外する。
                guard let box = try? candidate.boundingBox(for: range) else { continue }
                let rect = box.boundingBox
                let word = String(text[range])
                if word.isEmpty { continue }
                // Vision は左下原点なので、左上原点へ変換する。
                tokens.append([
                    "text": word,
                    "x": ShiftPhotoOcrPlugin.clamp(Double(rect.minX)),
                    "y": ShiftPhotoOcrPlugin.clamp(Double(1 - rect.maxY)),
                    "width": ShiftPhotoOcrPlugin.clamp(Double(rect.width)),
                    "height": ShiftPhotoOcrPlugin.clamp(Double(rect.height))
                ])
            }
        }
        call.resolve(["tokens": tokens])
    }

    private static func withinLimits(_ w: Int, _ h: Int) -> Bool {
        w > 0 && h > 0 && w <= maxSide && h <= maxSide && w * h <= maxPixels
    }

    private static func clamp(_ v: Double) -> Double {
        min(1.0, max(0.0, v))
    }
}
