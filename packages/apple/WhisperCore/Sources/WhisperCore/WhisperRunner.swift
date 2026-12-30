import Foundation
import whisper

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
  /// iOS refuses GPU work from an app in the background, so a transcription there passes `onGPU` false.
  public func transcribe(samples: [Float], modelPath: String, language: String, onGPU: Bool) throws -> String {
    guard !samples.isEmpty else { return "" }

    let ctx = try load(path: modelPath, onGPU: onGPU)
    var params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
    let threads = max(1, min(8, ProcessInfo.processInfo.processorCount - 2))

    params.n_threads = Int32(threads)
    params.print_progress = false
    params.print_timestamps = false
    params.no_timestamps = true

    let status: Int32 = language.withCString { lang in
      params.language = lang

      return samples.withUnsafeBufferPointer { buffer in
        whisper_full(ctx, params, buffer.baseAddress, Int32(buffer.count))
      }
    }

    guard status == 0 else { throw Failure.transcribeFailed(status) }

    let parts = (0..<whisper_full_n_segments(ctx)).compactMap { index in
      whisper_full_get_segment_text(ctx, index).map { String(cString: $0) }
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

  public static func clean(_ raw: String) -> String {
    let stripped = raw.replacingOccurrences(
      of: #"\[[^\]]*\]|\([^)]*\)"#, with: " ", options: .regularExpression)

    return stripped.split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
}
