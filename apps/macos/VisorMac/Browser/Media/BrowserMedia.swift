import AppKit
import VisorKit

@Observable
final class MediaMemory {
  // oxlint-disable-next-line visor/comments -- Chromium's profile on disk isn't kept per account either
  /// For the shared profile, whose sign-ins last as long. A profile kept in memory takes its answers along.
  static let shared = MediaMemory(key: "browser.media")

  var answers: MediaAnswers {
    didSet { if let key { UserDefaults.standard.set(try? JSONEncoder().encode(answers), forKey: key) } }
  }

  private let key: String?

  init(key: String? = nil) {
    self.key = key
    answers =
      key.flatMap(UserDefaults.standard.data).flatMap { try? JSONDecoder().decode(MediaAnswers.self, from: $0) }
      ?? MediaAnswers()
  }
}

@Observable
final class BrowserMedia {
  struct Blocked: Equatable {
    let site: PageOrigin
    let devices: Set<PageDevice>
  }

  private(set) var blocked: Blocked?
  private(set) var using: Set<PageDevice> = []
  private(set) var askers: [PageOrigin] = []
  private var questions = MediaQuestions()
  @ObservationIgnored private var granting: Set<UInt32> = []
  @ObservationIgnored var page: UnsafeMutableRawPointer?
  @ObservationIgnored var memory = MediaMemory.shared

  var question: MediaQuestions.Question? { questions.shown(by: memory.answers) }

  func ask(_ id: UInt32, origin: String, page address: String, permissions: UInt32) {
    guard let request = MediaRequest(id: id, origin: origin, page: address, permissions: permissions) else {
      return CEFRuntime.shared.answerMedia(page, id: id, allowed: false)
    }

    if !askers.contains(request.origin) { askers.append(request.origin) }

    if let allowed = questions.ask(request, by: memory.answers) { answer(request, allowed) }
  }

  func settle() {
    for (request, allowed) in questions.settle(by: memory.answers) { answer(request, allowed) }
  }

  func notNow() {
    for request in questions.notNow() { answer(request, false) }
  }

  func over(_ id: UInt32) {
    granting.remove(id)
    questions.over(id)
  }

  func started() {
    granting = []
    questions = MediaQuestions()
    blocked = nil
    askers = []
  }

  func use(microphone: Bool, camera: Bool) {
    using = Set((microphone ? [.microphone] : []) + (camera ? [.camera] : []))
  }

  func dismissBlocked() { blocked = nil }

  func close() {
    started()
    using = []
    page = nil
  }

  private func answer(_ request: MediaRequest, _ allowed: Bool) {
    guard allowed else { return CEFRuntime.shared.answerMedia(page, id: request.id, allowed: false) }

    granting.insert(request.id)

    Task {
      let refused = await MacDevices.refused(askingFor: request.devices)

      guard granting.remove(request.id) != nil else { return }

      blocked = refused.isEmpty ? nil : Blocked(site: request.origin, devices: refused)
      CEFRuntime.shared.answerMedia(page, id: request.id, allowed: refused.isEmpty)
    }
  }
}

extension BrowserTab {
  func changeMedia(of origin: PageOrigin, _ change: (inout MediaAnswers) -> Void) {
    let before = media.memory.answers.allowed(origin)

    change(&media.memory.answers)

    let lost = before.subtracting(media.memory.answers.allowed(origin))

    for tab in BrowserTabRegistry.shared.tabs(sharing: context) {
      tab.media.settle()

      if tab.media.askers.contains(origin), !tab.media.using.isDisjoint(with: lost) { tab.reload() }
    }
  }
}

extension visor_cef_callbacks_t {
  mutating func hearMedia() {
    on_page_started = { user in BrowserTab.tab(from: user)?.media.started() }
    on_media_asked = { user, id, origin, page, permissions in
      guard let origin, let page else { return }

      BrowserTab.tab(from: user)?.media.ask(
        id, origin: String(cString: origin), page: String(cString: page), permissions: permissions)
    }
    on_media_over = { user, id in BrowserTab.tab(from: user)?.media.over(id) }
    on_media_use = { user, microphone, camera in
      BrowserTab.tab(from: user)?.media.use(microphone: microphone, camera: camera)
    }
  }
}
