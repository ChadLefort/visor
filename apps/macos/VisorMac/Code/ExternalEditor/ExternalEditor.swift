import AppKit
import SwiftUI
import UniformTypeIdentifiers
import VisorKit
import WebKit

enum ExternalEditorKind: String, Codable, CaseIterable, Identifiable {
  case system, vscode, zed, neovim

  var id: String { rawValue }

  var name: String { EditorChoice.all.first { $0.id == rawValue }?.name ?? rawValue }

  var mark: Image {
    switch self {
    case .system: Image(systemName: "folder")
    case .vscode: Image("Brand-Vscode")
    case .zed: Image("Brand-Zed")
    case .neovim: Image("Brand-Neovim")
    }
  }

  var app: URL? {
    let workspace = NSWorkspace.shared

    return switch self {
    case .system: workspace.urlForApplication(withBundleIdentifier: "com.apple.finder")
    case .vscode: workspace.urlForApplication(withBundleIdentifier: "com.microsoft.VSCode")
    case .zed: workspace.urlForApplication(withBundleIdentifier: "dev.zed.Zed")
    case .neovim: URL(string: "multiplexer-links://nvim").flatMap(workspace.urlForApplication(toOpen:))
    }
  }

  var installed: Bool { self == .system || app != nil }

  // oxlint-disable-next-line visor/comments -- Multiplexer Links, not Neovim, handles multiplexer-links://nvim
  /// Neovim opens through Multiplexer Links, so its app's icon isn't Neovim's and it shows its own mark instead.
  var appIcon: NSImage? {
    guard self != .neovim, let app else { return nil }

    return NSWorkspace.shared.icon(forFile: app.path(percentEncoded: false))
  }

  fileprivate var tool: URL? {
    switch self {
    case .vscode: app?.appending(path: "Contents/Resources/app/bin/code")
    case .zed: app?.appending(path: "Contents/MacOS/cli")
    case .system, .neovim: nil
    }
  }
}

struct ExternalEditorPreferences: Codable, Equatable {
  struct Host: Codable, Equatable {
    let origin: String
    var ssh: String
  }

  var editor = ExternalEditorKind.system
  var hosts: [Host] = []

  private static let key = "externalEditor"

  static var saved: ExternalEditorPreferences {
    get {
      UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(Self.self, from: $0) } ?? Self()
    }
    set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: key) }
  }

  func ssh(for origin: URL) -> String? {
    hosts.first { $0.origin == origin.absoluteString.trimmingSuffix("/") }?.ssh
  }

  mutating func setSSH(_ ssh: String, for origin: URL) {
    let origin = origin.absoluteString.trimmingSuffix("/")

    hosts.removeAll { $0.origin == origin }

    if !ssh.isEmpty { hosts.append(Host(origin: origin, ssh: ssh)) }
  }
}

@MainActor
final class ExternalEditorHost: NSObject, WKScriptMessageHandlerWithReply {
  private static let handler = "visorExternalEditor"
  private static let script = """
    (() => {
      if ('visorEditor' in window) return;
      const call = (kind, value) => window.webkit.messageHandlers.\(handler).postMessage({kind, value});
      Object.defineProperty(window, 'visorEditor', {value: Object.freeze({
        home: location.origin,
        origins: Object.freeze([location.origin]),
        preferences: () => call('get'),
        installed: () => call('list'),
        save: () => Promise.reject(new Error('Choose an editor in Visor’s settings on this Mac.')),
        open: selection => call('open', selection),
      })});
    })();
    """

  private let client: VisorClient

  init(client: VisorClient) {
    self.client = client
  }

  func install(in controller: WKUserContentController) {
    controller.addScriptMessageHandler(self, contentWorld: .page, name: Self.handler)
    controller.addUserScript(WKUserScript(source: Self.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }

  static func remove(from controller: WKUserContentController) {
    controller.removeScriptMessageHandler(forName: handler, contentWorld: .page)
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) async -> (Any?, String?) {
    let origin = client.server.origin
    let from = message.frameInfo.securityOrigin

    guard message.frameInfo.isMainFrame, from.protocol == origin.scheme, from.host == origin.host(),
      from.port == (origin.port ?? 0)
    else { return (nil, "Open in editor works from Visor's Code page.") }

    guard let body = message.body as? [String: Any], let kind = body["kind"] as? String else {
      return (nil, "Visor didn't understand that request.")
    }

    switch kind {
    case "get":
      return (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(ExternalEditorPreferences.saved)), nil)
    case "list":
      return (ExternalEditorKind.allCases.filter(\.installed).map(\.rawValue), nil)
    case "open":
      let selection = body["value"] as? [String: Any] ?? [:]

      guard let folder = selection["folder"] as? String else { return (nil, "Choose a project and a file to open.") }

      do {
        try await ExternalEditor.open(
          client: client, folder: folder, path: selection["path"] as? String, line: selection["line"] as? Int)

        return (NSNull(), nil)
      } catch {
        return (nil, ExternalEditor.message(error))
      }
    default:
      return (nil, "Visor didn't understand that request.")
    }
  }

}

@MainActor
enum ExternalEditor {
  private static var opening = false

  static func open(client: VisorClient, folder: String, path: String? = nil, line: Int? = nil) async throws {
    guard !opening else { throw EditorProblem("An editor is already opening. Wait and try again.") }

    opening = true
    defer { opening = false }

    var query: [(key: String, value: String)] = [("folder", folder)]

    if let path { query.append(("path", path)) }
    if let line { query.append(("line", String(line))) }

    let target: EditorTarget = try await client.get(VisorClient.path(EditorChoice.targetPath, query))

    try await EditorLaunch(target: target, origin: client.server.origin).run()
  }

  static func open(client: VisorClient, folder: String, path: String? = nil, failure: Binding<String?>) {
    Task {
      do {
        try await open(client: client, folder: folder, path: path)
      } catch {
        failure.wrappedValue = message(error)
      }
    }
  }

  static func reaches(_ folder: String?) -> Bool { folder.map(RunsIn.isInVm) == false }

  static func message(_ error: any Error) -> String {
    (error as? EditorProblem)?.message ?? error.localizedDescription
  }

  static var name: String {
    let editor = ExternalEditorPreferences.saved.editor

    return editor == .system ? "Finder" : editor.name
  }

  static var mark: Image { ExternalEditorPreferences.saved.editor.mark }

  nonisolated static func hostName(_ origin: URL) -> String? {
    origin.host()?.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).lowercased()
  }

  // oxlint-disable-next-line visor/comments -- ProcessInfo.hostName blocks on a name lookup that can take seconds
  /// Loopback names answer without the computer's own name, which takes a blocking lookup to read.
  nonisolated static func isThisMac(_ origin: URL) -> Bool {
    guard let name = hostName(origin) else { return false }

    if name == "localhost" || name == "::1" || name.wholeMatch(of: /127(\.\d{1,3}){3}/) != nil { return true }

    let local = ProcessInfo.processInfo.hostName.lowercased().trimmingSuffix(".local")

    return name == local || name == "\(local).local"
  }
}

extension View {
  func editorFailureAlert(_ failure: Binding<String?>) -> some View {
    alert("Couldn't open the editor", isPresented: failure.shown()) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(failure.wrappedValue ?? "")
    }
  }
}

nonisolated private struct EditorTarget: Decodable {
  let project: String
  let file: String?
  let line: Int?
}

private struct EditorProblem: Error {
  let message: String

  init(_ message: String) {
    self.message = message
  }
}

private struct EditorLaunch {
  let target: EditorTarget
  let origin: URL

  func run() async throws {
    let preferences = ExternalEditorPreferences.saved
    let remote = !ExternalEditor.isThisMac(origin)
    let ssh = remote ? preferences.ssh(for: origin) : nil

    if remote && preferences.editor == .system {
      throw EditorProblem(
        "System default can't open remote projects. Choose VS Code, Zed or Neovim in Visor's settings. No files were downloaded."
      )
    }

    if preferences.editor == .neovim { return try openNeovim(remote: remote) }

    if remote && ssh == nil {
      throw EditorProblem("Add an SSH host for this Visor in Visor's settings. Remote paths are never opened locally.")
    }

    switch preferences.editor {
    case .system: try await openSystem()
    case .vscode: try await Self.launch(.vscode, vscodeArguments(ssh: ssh))
    case .zed: try await Self.launch(.zed, zedArguments(ssh: ssh))
    case .neovim: break
    }
  }

  private func openSystem() async throws {
    let workspace = NSWorkspace.shared

    guard let finder = ExternalEditorKind.system.app else {
      throw EditorProblem("Finder isn't available.")
    }

    try await workspace.open([URL(filePath: target.project)], withApplicationAt: finder, configuration: .init())

    // oxlint-disable-next-line visor/comments -- macOS runs a .command file opened through its default app
    // A file opens in the text editor, never through its own association, which could run a .command file.
    if let file = target.file, let text = workspace.urlForApplication(toOpen: .plainText) {
      try await workspace.open([URL(filePath: file)], withApplicationAt: text, configuration: .init())
    }
  }

  private func vscodeArguments(ssh: String?) throws -> [String] {
    if let file = target.file, file.lowercased().hasSuffix(".code-workspace") {
      throw EditorProblem(
        "VS Code treats this file as a workspace switch. Open the whole project instead, then open the file inside the editor."
      )
    }

    var arguments = ["--new-window"]

    if let ssh {
      let authority = "ssh-remote+\(ssh)"

      arguments += [
        "--remote", authority, "--folder-uri", "vscode-remote://\(authority)\(Self.uriPath(target.project))",
      ]
    } else {
      arguments.append(target.project)
    }

    if let file = target.file { arguments += ["--goto", "\(file):\(target.line ?? 1)"] }

    return arguments
  }

  private func zedArguments(ssh: String?) -> [String] {
    // oxlint-disable-next-line visor/comments -- Zed's CLI takes a single ssh:// path
    // Zed takes one SSH path, so a file opens alone and Zed picks its window.
    if let ssh, let file = target.file {
      return ["ssh://\(ssh)\(Self.uriPath(file))\(target.line.map { ":\($0):1" } ?? "")"]
    }

    var arguments = ["--new", ssh.map { "ssh://\($0)\(Self.uriPath(target.project))" } ?? target.project]

    if let file = target.file { arguments.append("\(file):\(target.line ?? 1)") }

    return arguments
  }

  private func openNeovim(remote: Bool) throws {
    var query = [URLQueryItem(name: "path", value: target.file ?? "\(target.project)/")]

    if let line = target.line { query.append(URLQueryItem(name: "line", value: String(line))) }
    if remote, let host = ExternalEditor.hostName(origin) { query.append(URLQueryItem(name: "host", value: host)) }

    var link = URLComponents(string: "multiplexer-links://nvim")

    link?.queryItems = query

    guard let url = link?.url, NSWorkspace.shared.open(url) else {
      throw EditorProblem("Neovim opens through Multiplexer Links. Check that it is installed on this Mac.")
    }
  }

  private static func uriPath(_ path: String) -> String {
    var allowed = CharacterSet.alphanumerics

    allowed.insert(charactersIn: "-_.!~*'()")

    return path.split(separator: "/", omittingEmptySubsequences: false)
      .map { $0.addingPercentEncoding(withAllowedCharacters: allowed) ?? String($0) }
      .joined(separator: "/")
  }

  private static func launch(_ editor: ExternalEditorKind, _ arguments: [String]) async throws {
    guard let tool = editor.tool else {
      throw EditorProblem("Could not launch \(editor.name). Check that it is installed on this Mac.")
    }

    let (status, reason) = try await run(tool, arguments)

    if reason == .uncaughtSignal {
      throw EditorProblem("The editor launcher timed out. Check the editor or SSH connection and try again.")
    }

    if status != 0 {
      throw EditorProblem("\(editor.name) could not open the project. Check its installation and SSH setup.")
    }
  }

  @concurrent
  private static func run(_ tool: URL, _ arguments: [String]) async throws -> (Int32, Process.TerminationReason) {
    let process = Process()

    process.executableURL = tool
    process.arguments = arguments
    process.standardOutput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice

    return try await withCheckedThrowingContinuation { done in
      process.terminationHandler = { done.resume(returning: ($0.terminationStatus, $0.terminationReason)) }

      do {
        try process.run()
      } catch {
        done.resume(
          throwing: EditorProblem("Could not launch \(tool.lastPathComponent). Check that it is installed on this Mac.")
        )

        return
      }

      DispatchQueue.global().asyncAfter(deadline: .now() + EditorChoice.launchTimeout) {
        if process.isRunning { process.terminate() }
      }
    }
  }
}

extension String {
  nonisolated fileprivate func trimmingSuffix(_ suffix: String) -> String {
    hasSuffix(suffix) ? String(dropLast(suffix.count)) : self
  }
}
