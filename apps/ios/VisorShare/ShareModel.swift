import Foundation
import Observation
import VisorKit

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
  @ObservationIgnored private let directory = FileManager.default.temporaryDirectory.appending(
    path: "shared-\(UUID().uuidString)")

  init(items: [NSExtensionItem], done: @escaping (_ cancelled: Bool) -> Void) {
    inputs = items
    self.done = done
  }

  var canStart: Bool { phase == .ready && (!items.isEmpty || !trimmedTask.isEmpty) }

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

    async let dashboard = ChatsService.dashboard.run(on: client)
    async let choice = try? ModelChoice.load(client)

    items = await SharedItems.load(inputs, into: directory)
    problem = items.skipped.first

    do {
      self.projects = try await dashboard.projects ?? []
    } catch let error as VisorError where error.signedOut {
      phase = .signedOut

      return
    } catch {
      problem = error.localizedDescription
    }

    let offered = await choice

    models = offered?.models ?? []
    defaultModel = offered?.defaultModel
    phase = .ready
  }

  func start() async {
    guard canStart, let client else { return }

    phase = .sending
    problem = nil

    do {
      var uploaded: [UploadedFile] = []

      for file in items.files { uploaded.append(try await client.upload(file.url, name: file.name)) }

      let agent = model?.settings(thinking: .off)
      let pictures = items.pictures.map(\.attachment)
      let chat = NewChat(
        content: items.content.message(task: task, files: uploaded), links: items.content.chatLinks,
        images: pictures.isEmpty ? nil : pictures, folder: project?.path, agent: agent)
      let started = try await client.startChat(chat)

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
      try await client.addTodo(todo)
      phase = .addedTodo(title: todo.title)
    } catch {
      fail(error)
    }
  }

  func finish(cancelled: Bool) {
    try? FileManager.default.removeItem(at: directory)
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
