#if os(macOS)
  import AppKit
  import Foundation
  import QuickLookUI
  import VisorKit

  final class QuickLookPreview: NSObject, QLPreviewPanelDataSource, QLPreviewPanelDelegate {
    static let shared = QuickLookPreview()

    private final class Item: NSObject, QLPreviewItem {
      let previewItemURL: URL?
      let previewItemTitle: String?

      init(url: URL, title: String?) {
        previewItemURL = url
        previewItemTitle = title
      }
    }

    private var currentKey: String?
    private var items: [Item] = []
    private var tempFiles: [URL] = []
    private var loadingTask: Task<Void, Never>?

    var isOpen: Bool {
      QLPreviewPanel.sharedPreviewPanelExists() && QLPreviewPanel.shared().isVisible
    }

    func attach(to panel: QLPreviewPanel) {
      panel.dataSource = self
      panel.delegate = self
      panel.reloadData()
    }

    func detach(from panel: QLPreviewPanel) {
      if panel.dataSource === self { panel.dataSource = nil }
      if panel.delegate === self { panel.delegate = nil }
      cleanupTempFiles()
    }

    func toggleCodeFile(path: String, in directory: String, client: VisorClient, app: AppModel) {
      let key = "code:\(directory)/\(path)"

      if closeIfShowing(key: key) { return }

      loadingTask?.cancel()

      if let local = localCodeURL(path: path, in: directory, client: client) {
        present(url: local, title: local.lastPathComponent, key: key, temporary: false)
        return
      }

      loadingTask = Task {
        do {
          let file = try await client.codeFile(path, in: directory)

          guard !Task.isCancelled else { return }

          guard let text = file.text else {
            app.failure = file.unavailable ?? "Couldn't preview \(URL(filePath: path).lastPathComponent)."
            return
          }

          let name = URL(filePath: path).lastPathComponent
          let temp = try writeTemporary(Data(text.utf8), named: name)

          present(url: temp, title: name, key: key, temporary: true)
        } catch is CancellationError {
          return
        } catch {
          app.failure = "Couldn't preview \(URL(filePath: path).lastPathComponent): \(error.localizedDescription)"
        }
      }
    }

    func toggleAttachment(_ file: UploadedFile.Listed, client: VisorClient, app: AppModel) {
      let key = "attachment:\(file.id)"

      if closeIfShowing(key: key) { return }

      loadingTask?.cancel()
      loadingTask = Task {
        do {
          let url = try await MediaStore.shared.file(file, client)

          guard !Task.isCancelled else { return }

          present(url: url, title: file.name, key: key, temporary: false)
        } catch is CancellationError {
          return
        } catch {
          app.failure = "\(file.name) didn't open. \(error.localizedDescription)"
        }
      }
    }

    func toggleUploaded(_ file: UploadedFile, client: VisorClient, app: AppModel) {
      guard let listed = UploadedFile.messageFiles(UploadedFile.withFiles("", [file])).files.first else { return }

      toggleAttachment(listed, client: client, app: app)
    }

    func numberOfPreviewItems(in panel: QLPreviewPanel!) -> Int {
      items.count
    }

    func previewPanel(_ panel: QLPreviewPanel!, previewItemAt index: Int) -> (any QLPreviewItem)! {
      items[index]
    }

    private func closeIfShowing(key: String) -> Bool {
      guard isOpen, currentKey == key else { return false }

      QLPreviewPanel.shared().orderOut(nil)
      currentKey = nil
      cleanupTempFiles()

      return true
    }

    private func present(url: URL, title: String?, key: String, temporary: Bool) {
      cleanupTempFiles()

      if temporary { tempFiles.append(url) }

      currentKey = key
      items = [Item(url: url, title: title)]

      guard let panel = QLPreviewPanel.shared() else { return }

      panel.dataSource = self
      panel.delegate = self
      panel.reloadData()
      panel.makeKeyAndOrderFront(nil)
    }

    private func localCodeURL(path: String, in directory: String, client: VisorClient) -> URL? {
      guard let host = client.server.origin.host()?.lowercased(),
        host == "127.0.0.1" || host == "localhost" || host == "::1"
      else { return nil }

      let candidate = URL(filePath: directory).appending(path: path).standardizedFileURL
      let root = URL(filePath: directory).standardizedFileURL.path

      guard candidate.path == root || candidate.path.hasPrefix(root + "/"),
        FileManager.default.fileExists(atPath: candidate.path)
      else { return nil }

      return candidate
    }

    private func writeTemporary(_ data: Data, named name: String) throws -> URL {
      let folder = FileManager.default.temporaryDirectory.appending(path: "visor-quicklook-\(UUID().uuidString)")

      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

      let safeName = name.isEmpty ? "file" : name
      let fileURL = folder.appending(path: safeName)

      try data.write(to: fileURL, options: .atomic)

      return fileURL
    }

    private func cleanupTempFiles() {
      for url in tempFiles {
        try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
      }

      tempFiles = []
    }
  }
#endif
