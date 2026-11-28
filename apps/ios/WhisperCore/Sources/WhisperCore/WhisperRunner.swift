import Foundation
import whisper

/// Runs whisper.cpp on-device over 16 kHz mono Float32 PCM audio, caching the loaded model context
/// across consecutive dictations until the model path changes or `unload()` is called.
public actor WhisperRunner {
  public static let sampleRate: Double = 16_000

  public enum Failure: LocalizedError, Equatable {
    case loadFailed
    case transcribeFailed(Int32)

    public var errorDescription: String? {
      switch self {
      case .loadFailed: "Couldn't load the Whisper model."
      case .transcribeFailed(let code): "Whisper couldn't transcribe the recording (code \(code))."
      }
    }
  }

  private var context: OpaquePointer?
  private var loadedPath: String?
  private var loadedOnGPU = false

  public init() {}

  isolated deinit {
    if let context { whisper_free(context) }
  }

  public func unload() {
    if let context { whisper_free(context) }

    context = nil
    loadedPath = nil
  }

  public func unloadIfLoaded(path: String) {
    if loadedPath == path { unload() }
  }

  /// Transcribes 16 kHz mono Float32 PCM `samples` using the ggml model file at `modelPath`.
  /// Pass `"en"` for English-only models or `nil` for multilingual auto-detection.
  /// iOS refuses GPU work from an app in the background, so a transcription there passes `onGPU` false.
  public func transcribe(samples: [Float], modelPath: String, language: String?, onGPU: Bool) throws -> String {
    guard !samples.isEmpty else { return "" }

    let ctx = try load(path: modelPath, onGPU: onGPU)
    var params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
    let threads = max(1, min(8, ProcessInfo.processInfo.processorCount - 2))

    params.n_threads = Int32(threads)
    params.print_realtime = false
    params.print_progress = false
    params.print_timestamps = false
    params.print_special = false
    params.no_timestamps = true
    params.single_segment = false
    params.translate = false

    let resolved = Self.resolvedLanguage(language)
    let status: Int32 = resolved.withCString { lang in
      params.language = lang

      return samples.withUnsafeBufferPointer { buffer in
        whisper_full(ctx, params, buffer.baseAddress, Int32(buffer.count))
      }
    }

    guard status == 0 else { throw Failure.transcribeFailed(status) }

    let count = whisper_full_n_segments(ctx)
    var parts: [String] = []

    parts.reserveCapacity(Int(count))

    for index in 0..<count {
      if let raw = whisper_full_get_segment_text(ctx, index) {
        parts.append(String(cString: raw))
      }
    }

    return Self.clean(parts.joined())
  }

  private func load(path: String, onGPU: Bool) throws -> OpaquePointer {
    #if targetEnvironment(simulator)
      let gpu = false
    #else
      let gpu = onGPU
    #endif

    if let context, loadedPath == path, loadedOnGPU == gpu { return context }

    unload()

    var cparams = whisper_context_default_params()

    cparams.use_gpu = gpu

    guard let created = whisper_init_from_file_with_params(path, cparams) else { throw Failure.loadFailed }

    context = created
    loadedPath = path
    loadedOnGPU = gpu

    return created
  }

  public static func resolvedLanguage(_ language: String?) -> String {
    guard let language, !language.isEmpty else { return "auto" }

    return language
  }

  /// Strips Whisper's non-speech markers like `[BLANK_AUDIO]` or `(silence)` and normalizes spacing.
  public static func clean(_ raw: String) -> String {
    let stripped = raw.replacingOccurrences(
      of: #"\[[^\]]*\]|\([^)]*\)"#, with: " ", options: .regularExpression)

    return stripped.split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
}
