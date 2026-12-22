import OSLog
import SwiftUI
import UniformTypeIdentifiers
import VisorKit

#if canImport(UIKit)
  import UIKit
#endif
#if canImport(AppKit)
  import AppKit
#endif

struct DiagnosticsView: View {
  @State private var minutes = LogExport.defaultMinutes
  @State private var busy = false
  @State private var status: String?
  @State private var exportedURL: URL?
  @State private var exportDocument: DiagnosticsDocument?
  @State private var exporting = false

  private let windows = [15, 30, 60]

  var body: some View {
    SettingsList {
      Section {
        window.onChange(of: minutes) { _, _ in
          exportedURL = nil
          status = nil
        }

        actions.disabled(busy)
      } footer: {
        VStack(alignment: .leading, spacing: 6) {
          Text(
            "Reads recent entries from this process only (\(Log.subsystem)). File contents, message text, tokens and query strings are omitted."
          )
          if let status {
            Text(status).foregroundStyle(Palette.accent)
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .pageTitle("Diagnostics")
    .fileExporter(
      isPresented: $exporting,
      document: exportDocument,
      contentType: .plainText,
      defaultFilename: exportedURL?.lastPathComponent ?? "visor-diagnostics.txt"
    ) { result in
      switch result {
      case .success:
        status = "Saved diagnostics file."
      case .failure(let error):
        if !(error is CancellationError) {
          Log.diagnostics.error("export save failed: \(Log.errorType(error), privacy: .public)")
          status = "Couldn't save diagnostics."
        }
      }
    }
  }

  #if canImport(UIKit)
    private var window: some View {
      Picker("Time window", selection: $minutes) {
        ForEach(windows, id: \.self) { Text(Self.name($0)).tag($0) }
      }
    }

    @ViewBuilder private var actions: some View {
      Button("Copy diagnostics", systemImage: "doc.on.doc") { Task { await copyLogs() } }
      Button("Export diagnostics", systemImage: "square.and.arrow.up") { Task { await exportLogs() } }

      if let exportedURL {
        ShareLink(item: exportedURL) { Label("Share exported file", systemImage: "paperplane") }
      }
    }
  #else
    private var window: some View {
      LabeledContent("Time window") {
        BoardPicker(title: "Time window", selection: $minutes, choices: windows.map { ($0, Self.name($0)) })
      }
    }

    private var actions: some View {
      SettingsAction(title: "Recent log") {
        Button("Copy", systemImage: "doc.on.doc") { Task { await copyLogs() } }
        Button("Export…", systemImage: "square.and.arrow.up") { Task { await exportLogs() } }
      }
    }
  #endif

  private static func name(_ minutes: Int) -> String { "Last \(minutes) minutes" }

  private func copyLogs() async {
    busy = true
    defer { busy = false }

    let selected = minutes

    do {
      let text = try await Task.detached { try LogExport.collect(minutes: selected) }.value

      #if canImport(UIKit)
        UIPasteboard.general.string = text
      #elseif canImport(AppKit)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
      #endif
      status = "Copied diagnostics to the clipboard."
    } catch {
      Log.diagnostics.error("collect failed: \(Log.errorType(error), privacy: .public)")
      status = "Couldn't read recent logs."
    }
  }

  private func exportLogs() async {
    busy = true
    defer { busy = false }

    let selected = minutes

    do {
      let url = try await Task.detached { try LogExport.writeFile(minutes: selected) }.value
      let text = try await Task.detached { try String(contentsOf: url, encoding: .utf8) }.value

      exportedURL = url
      exportDocument = DiagnosticsDocument(text: text)
      exporting = true
    } catch {
      Log.diagnostics.error("export failed: \(Log.errorType(error), privacy: .public)")
      status = "Couldn't export recent logs."
    }
  }
}

private struct DiagnosticsDocument: FileDocument {
  static var readableContentTypes: [UTType] { [.plainText] }

  var text: String

  init(text: String) {
    self.text = text
  }

  init(configuration: ReadConfiguration) throws {
    text = configuration.file.regularFileContents.map { String(decoding: $0, as: UTF8.self) } ?? ""
  }

  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    FileWrapper(regularFileWithContents: Data(text.utf8))
  }
}
