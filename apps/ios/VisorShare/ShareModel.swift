import Foundation
import Observation
import VisorKit

/// The share sheet's state: what was shared, where the chat starts, and how starting it went.
@Observable
final class ShareModel {
  enum Phase: Equatable {
    case loading
    case signedOut
    case ready
    case sending
    case started(summary: String)
    case addedTodo(title: String)
  }

  private(set) var phase = Phase.loading
  private(set) var items = SharedItems()
  private(set) var projects: [Project] = []
  private(set) var models: [ModelOption] = []
  private(set) var defaultModel: ModelOption?
  var task = ""
  var project: Project?
  var model: ModelOption?
  var problem: String?

  @ObservationIgnored private let inputs: [NSExtensionItem]
  @ObservationIgnored private let done: (_ cancelled: Bool) -> Void
  @ObservationIgnored private var client: VisorClient?
  /// Where shared files wait to upload, removed when the sheet goes.
  @ObservationIgnored private let folder = FileManager.default.temporaryDirectory.appending(
    path: "shared-\(UUID().uuidString)")

  init(items: [NSExtensionItem], done: @escaping (_ cancelled: Bool) -> Void) {
    inputs = items
    self.done = done
  }

  var canStart: Bool { phase == .ready && (!items.isEmpty || !trimmedTask.isEmpty) }

  /// A todo takes links and text, not pictures or files.
  var canAddTodo: Bool {
    phase == .ready && items.pictures.isEmpty && items.files.isEmpty
      && items.content.todo(task: task, project: project?.path) != nil
  }

  private var trimmedTask: String { task.trimmingCharacters(in: .whitespacesAndNewlines) }

  func load() async {
    guard phase == .loading else { return }

    guard let session = AppGroup.session?.load() else {
      phase = .signedOut

      return
    }

    let client = VisorClient(server: session.server, cookie: session.cookie)

    self.client = client

    nonisolated struct Projects: Decodable { let projects: [Project]? }
    nonisolated struct Catalog: Decodable { let models: [ModelOption] }
    nonisolated struct Saved: Decodable {
      struct Values: Decodable {
        let provider: String?
        let model: String?
      }

      let settings: Values
    }

    async let projects = client.get("/api/dashboard", as: Projects.self)
    async let catalog = try? client.get("/api/models/available", as: Catalog.self)
    async let saved = try? client.get("/api/settings", as: Saved.self)

    items = await SharedItems.load(inputs, into: folder)
    problem = items.skipped.first

    do {
      self.projects = try await projects.projects ?? []
    } catch let error as VisorError where error.signedOut {
      phase = .signedOut

      return
    } catch {
      problem = error.localizedDescription
    }

    models = await catalog?.models ?? []

    let settings = await saved?.settings

    defaultModel = models.first { $0.provider == settings?.provider && $0.id == settings?.model } ?? models.first
    phase = .ready
  }

  func start() async {
    guard canStart, let client else { return }

    phase = .sending
    problem = nil

    do {
      var uploaded: [UploadedFile] = []

      for file in items.files {
        let body = folder.appending(path: UUID().uuidString + ".json")

        defer { try? FileManager.default.removeItem(at: body) }

        try UploadedFile.writeUploadBody(name: file.name, contents: file.url, to: body)
        uploaded.append(try await client.post("/api/uploads", bodyFile: body))
      }

      let agent = model.map { picked in
        AgentSettings(
          provider: picked.provider, modelId: picked.id,
          thinkingLevel: picked.thinkingLevels.contains(.off) ? .off : picked.thinkingLevels.first ?? .off)
      }
      let pictures = items.pictures.map(\.attachment)
      let chat = NewChat(
        content: items.content.message(task: task, files: uploaded), links: items.content.itemLinks,
        images: pictures.isEmpty ? nil : pictures, folder: project?.path, agent: agent)
      let started: StartedChat = try await client.post("/api/chats", chat)

      phase = .started(summary: started.summary)
    } catch {
      fail(error)
    }
  }

  func addTodo() async {
    guard canAddTodo, let client, let todo = items.content.todo(task: task, project: project?.path) else { return }

    phase = .sending
    problem = nil

    do {
      try await client.send("/api/todos", todo)
      phase = .addedTodo(title: todo.title)
    } catch {
      fail(error)
    }
  }

  func finish(cancelled: Bool) {
    try? FileManager.default.removeItem(at: folder)
    done(cancelled)
  }

  private func fail(_ error: any Error) {
    if (error as? VisorError)?.signedOut == true {
      phase = .signedOut
    } else {
      problem = error.localizedDescription
      phase = .ready
    }
  }
}
