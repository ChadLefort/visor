import CryptoKit
import Foundation
import Observation
import VisorKit
import WhisperCore

@Observable
final class WhisperStore {
  struct NotInstalled: LocalizedError {
    #if os(macOS)
      private static let place = "Bot"
    #else
      private static let place = "Settings"
    #endif

    var errorDescription: String? { "Download a Whisper model in \(Self.place), Voice first." }
  }

  static let shared = WhisperStore()
  private static let engineKey = "dictationEngine"
  private static let modelKey = "whisperModel"

  var engine: DictationEngine {
    didSet { UserDefaults.standard.set(engine.rawValue, forKey: Self.engineKey) }
  }

  var selectedModelId: String {
    didSet { UserDefaults.standard.set(selectedModelId, forKey: Self.modelKey) }
  }

  private(set) var installed: Set<String> = []
  private(set) var progress: [String: Double] = [:]
  var error: String?

  @ObservationIgnored private let runner = WhisperRunner()
  @ObservationIgnored private var downloads: [String: Task<Void, Never>] = [:]

  init() {
    let savedEngine = UserDefaults.standard.string(forKey: Self.engineKey)

    engine = savedEngine.flatMap(DictationEngine.init(rawValue:)) ?? .apple
    selectedModelId = UserDefaults.standard.string(forKey: Self.modelKey) ?? WhisperModel.defaultId
    refreshInstalled()
  }

  var activeModel: WhisperModel? {
    WhisperModel.resolve(preferred: selectedModelId, installed: installed)
  }

  var usesWhisper: Bool { engine == .whisper && activeModel != nil }

  func refreshInstalled() {
    guard let directory = Self.modelsDirectory else {
      installed = []

      return
    }

    installed = Set(
      WhisperModel.all.compactMap { model in
        FileManager.default.fileExists(atPath: directory.appending(path: model.filename).path) ? model.id : nil
      }
    )
  }

  func select(_ model: WhisperModel) {
    guard installed.contains(model.id) else { return }

    selectedModelId = model.id
  }

  func download(_ model: WhisperModel) {
    guard downloads[model.id] == nil, !installed.contains(model.id) else { return }

    guard let source = model.downloadURL, let destination = fileURL(for: model) else {
      error = "Couldn't prepare a place for \(model.name)."

      return
    }

    error = nil
    progress[model.id] = 0

    downloads[model.id] = Task {
      do {
        try await ModelDownload.fetch(source, to: destination, sha256: model.sha256) { value in
          Task { @MainActor in
            if self.progress[model.id] != nil { self.progress[model.id] = value }
          }
        }
      } catch {
        if !Task.isCancelled { self.error = "Couldn't download \(model.name): \(error.localizedDescription)" }
      }

      guard !Task.isCancelled else { return }

      downloads[model.id] = nil
      progress[model.id] = nil
      refreshInstalled()

      if installed.contains(model.id), !installed.contains(selectedModelId) { selectedModelId = model.id }
    }
  }

  func cancelDownload(_ model: WhisperModel) {
    downloads[model.id]?.cancel()
    downloads[model.id] = nil
    progress[model.id] = nil
  }

  func delete(_ model: WhisperModel) {
    cancelDownload(model)

    guard let url = fileURL(for: model) else { return }

    error = nil
    Task {
      await runner.unloadIfLoaded(path: url.path)

      do {
        if FileManager.default.fileExists(atPath: url.path) {
          try FileManager.default.removeItem(at: url)
        }
      } catch {
        self.error = "Couldn't delete \(model.name): \(error.localizedDescription)"
      }

      refreshInstalled()

      if selectedModelId == model.id, let fallback = activeModel { selectedModelId = fallback.id }
    }
  }

  func transcribe(samples: [Float]) async throws -> String {
    guard let model = activeModel, let url = fileURL(for: model) else { throw NotInstalled() }

    return try await runner.transcribe(
      samples: samples, modelPath: url.path, language: WhisperModel.language, onGPU: Self.transcribesOnGPU)
  }

  private func fileURL(for model: WhisperModel) -> URL? {
    Self.modelsDirectory?.appending(path: model.filename)
  }

  private static var modelsDirectory: URL? {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
      .appending(path: "WhisperModels", directoryHint: .isDirectory)
  }
}

private nonisolated enum ModelDownload {
  private struct IntegrityFailure: LocalizedError {
    var errorDescription: String? { "The downloaded file didn't match the expected checksum." }
  }

  private final class Watch: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let onProgress: @Sendable (Double) -> Void
    private var watching: NSKeyValueObservation?

    init(_ onProgress: @escaping @Sendable (Double) -> Void) { self.onProgress = onProgress }

    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
      watching = task.progress.observe(\.fractionCompleted) { [onProgress] progress, _ in
        onProgress(progress.fractionCompleted)
      }
    }
  }

  @concurrent static func fetch(
    _ source: URL, to destination: URL, sha256: String, onProgress: @escaping @Sendable (Double) -> Void
  ) async throws {
    let files = FileManager.default
    let (location, response) = try await URLSession.shared.download(from: source, delegate: Watch(onProgress))

    defer { try? files.removeItem(at: location) }

    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
      throw URLError(.badServerResponse)
    }

    guard try sha256Hex(of: location) == sha256.lowercased() else { throw IntegrityFailure() }

    try Task.checkCancellation()
    try files.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)

    if files.fileExists(atPath: destination.path) { try files.removeItem(at: destination) }

    try files.moveItem(at: location, to: destination)

    var values = URLResourceValues()
    var target = destination

    values.isExcludedFromBackup = true
    try? target.setResourceValues(values)
  }

  private static func sha256Hex(of url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)

    defer { try? handle.close() }

    var hasher = SHA256()

    while true {
      let chunk: Data? = try autoreleasepool { try handle.read(upToCount: 1_048_576) }

      guard let chunk, !chunk.isEmpty else { break }

      hasher.update(data: chunk)
    }

    return hasher.finalize().hex
  }
}
