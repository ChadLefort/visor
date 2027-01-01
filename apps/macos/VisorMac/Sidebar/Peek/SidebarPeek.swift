import AppKit
import Observation
import SwiftUI
import VisorKit

@Observable
final class SidebarPeek {
  static let shared = SidebarPeek()

  enum Subject: Equatable, Identifiable {
    case row(SidebarRow)
    case project(Project, [Ticket])

    init?(_ row: SidebarRow) {
      switch row.target {
      case .conversation, .need, .linked, .run, .pull, .issue, .assigned: self = .row(row)
      case .project, .dismissed, .stack, .fold, .note: return nil
      }
    }

    var id: String {
      switch self {
      case .row(let row): row.id
      case .project(let project, _): "project:\(project.path)"
      }
    }
  }

  private static let rest = Duration.milliseconds(400)
  private static let step = Duration.milliseconds(140)
  private static let grace = Duration.milliseconds(260)

  private(set) var asked: Subject?
  private(set) var shown: Subject?
  private(set) var top: CGFloat = 0
  private(set) var held = false
  var drafts: [String: String] = [:]
  @ObservationIgnored var typing = false
  @ObservationIgnored private var overCard = false
  @ObservationIgnored private var pointed: String?
  @ObservationIgnored private weak var anchor: NSView?
  @ObservationIgnored private var cursor: Subject?
  @ObservationIgnored private var waiting: Task<Void, Never>?
  @ObservationIgnored private var monitor: Any?

  private init() {}

  func hover(_ subject: Subject, inside: Bool) {
    if inside { pointed = subject.id } else if pointed == subject.id { pointed = nil } else { return }

    guard !held, !typing else { return }

    waiting?.cancel()

    guard inside else { return leave() }

    guard NSEvent.pressedMouseButtons == 0, asked?.id != subject.id else { return }

    after(shown == nil ? Self.rest : Self.step) { $0.asked = subject }
  }

  func hoverCard(_ inside: Bool) {
    overCard = inside

    if inside { waiting?.cancel() } else if !held, !typing { leave() }
  }

  func cursor(at subject: Subject?) {
    cursor = subject

    guard held, subject?.id != asked?.id else { return }

    if let subject { asked = subject } else { close() }
  }

  func toggle() {
    if shown != nil { return close() }

    guard let cursor else { return }

    waiting?.cancel()
    held = true
    asked = cursor
  }

  func close() {
    waiting?.cancel()
    asked = nil
    shown = nil
    held = false
    typing = false
    overCard = false
    anchor = nil

    if let monitor { NSEvent.removeMonitor(monitor) }

    monitor = nil
  }

  func place(_ id: String, from view: NSView) {
    guard let asked, asked.id == id, let window = view.window, let content = window.contentView else { return }

    top = content.bounds.height - view.convert(view.bounds, to: nil).maxY
    anchor = view
    shown = asked
    watch()
  }

  func left(_ id: String, _ view: NSView) { if asked?.id == id, anchor === view, !held { close() } }

  private func leave() { after(Self.grace) { if !$0.overCard, !$0.typing { $0.close() } } }

  private func after(_ delay: Duration, _ act: @escaping (SidebarPeek) -> Void) {
    waiting = Task { [weak self] in
      try? await Task.sleep(for: delay)

      if let self, !Task.isCancelled { act(self) }
    }
  }

  private func watch() {
    guard monitor == nil else { return }

    monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .scrollWheel]) { event in
      MainActor.assumeIsolated { if !Self.shared.overCard { Self.shared.close() } }

      return event
    }
  }
}

extension View {
  func peeks(_ subject: SidebarPeek.Subject?, chosen: Bool) -> some View {
    modifier(PeekSpot(subject: subject, chosen: chosen))
  }
}

private struct PeekSpot: ViewModifier {
  let subject: SidebarPeek.Subject?
  let chosen: Bool

  func body(content: Content) -> some View {
    content
      .onRestingHover { inside in
        if let subject, !chosen || !inside { SidebarPeek.shared.hover(subject, inside: inside) }
      }
      .background {
        if let subject, SidebarPeek.shared.asked?.id == subject.id { PeekAnchor(id: subject.id) }
      }
  }
}

private struct PeekAnchor: NSViewRepresentable {
  let id: String

  func makeNSView(context: Context) -> PeekAnchorView { PeekAnchorView(id: id) }

  func updateNSView(_ view: PeekAnchorView, context: Context) {}

  static func dismantleNSView(_ view: PeekAnchorView, coordinator: ()) { SidebarPeek.shared.left(view.id, view) }
}

private final class PeekAnchorView: ClickThroughView {
  let id: String

  init(id: String) {
    self.id = id
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    // oxlint-disable-next-line visor/comments -- the view has no size until the row's next layout, and a List scrolls to a row chosen by key after that
    Task { if window != nil { SidebarPeek.shared.place(id, from: self) } }
  }
}
