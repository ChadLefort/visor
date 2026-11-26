import Foundation
import Observation
import VisorKit
import WhisperCore

/// Manages local Whisper model downloads, selection, and transcription for on-device dictation.
@Observable
final class WhisperStore {
  struct NotInstalled: LocalizedError {
    var errorDescription: String? { "Download a Whisper model in Settings, Voice first." }
  }

  static let shared = WhisperStore()

  var engine: DictationEngine {
    didSet { UserDefaults.standard.set(engine.rawValue, forKey: AppPreferences.dictationEngine) }
  }

  var selectedModelId: String {
    didSet { UserDefaults.standard.set(selectedModelId, forKey: AppPreferences.whisperModel) }
  }

  private(set) var installed: Set<String> = []
  private(set) var progress: [String: Double] = [:]
  var error: String?

  @ObservationIgnored private let runner = WhisperRunner()
  @ObservationIgnored private var downloads: [String: ModelDownload] = [:]

  init() {
    let savedEngine = UserDefaults.standard.string(forKey: AppPreferences.dictationEngine)

    engine = savedEngine.flatMap(DictationEngine.init(rawValue:)) ?? .apple
    selectedModelId = UserDefaults.standard.string(forKey: AppPreferences.whisperModel) ?? WhisperModel.defaultId
    refreshInstalled()
  }

  var activeModel: WhisperModel? {
    WhisperModel.resolve(preferred: selectedModelId, installed: installed)
  }

  func refreshInstalled() {
    guard let folder = Self.modelsFolder else {
      installed = []

      return
    }

    installed = Set(
      WhisperModel.all.compactMap { model in
        FileManager.default.fileExists(atPath: folder.appending(path: model.filename).path) ? model.id : nil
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

    let transfer = ModelDownload(
      source: source, destination: destination,
      onProgress: { [weak self] value in
        Task { @MainActor in self?.progress[model.id] = value }
      },
      onDone: { [weak self] failure in
        Task { @MainActor in
          guard let self else { return }

          self.downloads[model.id] = nil
          self.progress[model.id] = nil

          if let failure {
            if (failure as NSError).code != NSURLErrorCancelled {
              self.error = "Couldn't download \(model.name): \(failure.localizedDescription)"
            }

            return
          }

          self.refreshInstalled()

          if !self.installed.contains(self.selectedModelId) { self.selectedModelId = model.id }
        }
      }
    )

    downloads[model.id] = transfer
    transfer.start()
  }

  func cancelDownload(_ model: WhisperModel) {
    downloads[model.id]?.cancel()
    downloads[model.id] = nil
    progress[model.id] = nil
  }

  func delete(_ model: WhisperModel) {
    cancelDownload(model)

    guard let url = fileURL(for: model) else { return }

    Task { await runner.unloadIfLoaded(path: url.path) }
    try? FileManager.default.removeItem(at: url)
    refreshInstalled()

    if selectedModelId == model.id, let fallback = activeModel { selectedModelId = fallback.id }
  }

  func transcribe(samples: [Float]) async throws -> String {
    guard let model = activeModel, let url = fileURL(for: model) else { throw NotInstalled() }

    return try await runner.transcribe(samples: samples, modelPath: url.path, language: model.language)
  }

  private func fileURL(for model: WhisperModel) -> URL? {
    Self.modelsFolder?.appending(path: model.filename)
  }

  private static var modelsFolder: URL? {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
      .appending(path: "WhisperModels", directoryHint: .isDirectory)
  }
}

/// Streams a Whisper ggml model directly to disk without holding it in memory.
private final class ModelDownload: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
  private let source: URL
  private let destination: URL
  private let onProgress: @Sendable (Double) -> Void
  private let onDone: @Sendable (Error?) -> Void
  private let lock = NSLock()
  private var session: URLSession?
  private var task: URLSessionDownloadTask?
  private var finished = false

  init(
    source: URL, destination: URL, onProgress: @escaping @Sendable (Double) -> Void,
    onDone: @escaping @Sendable (Error?) -> Void
  ) {
    self.source = source
    self.destination = destination
    self.onProgress = onProgress
    self.onDone = onDone
  }

  func start() {
    let session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
    let task = session.downloadTask(with: source)

    lock.withLock {
      self.session = session
      self.task = task
    }
    task.resume()
  }

  func cancel() {
    let (task, session) = lock.withLock { (self.task, self.session) }

    task?.cancel()
    session?.invalidateAndCancel()
  }

  func urlSession(
    _ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
    totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
  ) {
    guard totalBytesExpectedToWrite > 0 else { return }

    onProgress(min(1, max(0, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite))))
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    if let http = downloadTask.response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
      finish(URLError(.badServerResponse))

      return
    }

    do {
      let folder = destination.deletingLastPathComponent()

      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

      if FileManager.default.fileExists(atPath: destination.path) {
        try FileManager.default.removeItem(at: destination)
      }

      try FileManager.default.moveItem(at: location, to: destination)

      var values = URLResourceValues()

      values.isExcludedFromBackup = true
      var target = destination

      try? target.setResourceValues(values)
      finish(nil)
    } catch {
      finish(error)
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    if let error { finish(error) }
  }

  private func finish(_ error: Error?) {
    let shouldReport = lock.withLock {
      if finished { return false }

      finished = true

      return true
    }

    guard shouldReport else { return }

    lock.withLock { session }?.finishTasksAndInvalidate()
    onDone(error)
  }
}
