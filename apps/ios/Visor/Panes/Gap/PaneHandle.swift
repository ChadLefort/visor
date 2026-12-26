import SwiftUI
import VisorKit

struct PaneHandle: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let gap: PhoneGap
  @State private var pull: Double?

  var body: some View {
    let row = gap.divider.axis == .row
    let away = gap.held ? pull ?? 0 : 0

    Capsule()
      .fill(pull == nil ? Palette.muted : Palette.accent)
      .frame(width: row ? 5 : 52, height: row ? 52 : 5)
      .animation(pull == nil && !reduceMotion ? .snappy : nil) { $0.offset(x: row ? away : 0, y: row ? 0 : away) }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .overlay { PaneGrip(gap: gap, panes: app.panes, pull: $pull) }
  }
}

// oxlint-disable-next-line visor/comments -- a SwiftUI Menu opens on touch down and takes the drag
/// One place to tap for the menu and to drag. A SwiftUI menu would take the finger before the drag starts, so the
/// button under it has no touches of its own and is opened by a tap.
private struct PaneGrip: UIViewRepresentable {
  let gap: PhoneGap
  let panes: PhonePaneStore
  @Binding var pull: Double?

  func makeUIView(context: Context) -> Grip { Grip(gap: gap, panes: panes) }

  func updateUIView(_ grip: Grip, context: Context) {
    grip.gap = gap
    grip.pulled = { pull = $0 }
  }

  static func dismantleUIView(_ grip: Grip, coordinator: ()) { grip.letGo() }
}

private final class Grip: UIView {
  private struct Drag {
    let middle: Double
    let share: Double
    var release: PhoneGap.Release
  }

  private struct Item {
    let title: String
    let symbol: String
    let perform: () -> Void
  }

  var gap: PhoneGap
  var pulled: (Double?) -> Void = { _ in }
  private let panes: PhonePaneStore
  private let button = UIButton(type: .custom)
  private lazy var ticks = UISelectionFeedbackGenerator(view: self)
  private var drag: Drag?

  init(gap: PhoneGap, panes: PhonePaneStore) {
    self.gap = gap
    self.panes = panes
    super.init(frame: .zero)
    isAccessibilityElement = true
    accessibilityIdentifier = "pane-divider"
    button.isUserInteractionEnabled = false
    button.showsMenuAsPrimaryAction = true
    button.preferredMenuElementOrder = .fixed
    button.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(button)
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(openMenu)))
    addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(dragged)))
  }

  required init?(coder: NSCoder) { nil }

  private var row: Bool { gap.divider.axis == .row }
  private var share: Double { gap.share(at: gap.divider.middle) }

  // MARK: Dragging

  @objc private func dragged(_ pan: UIPanGestureRecognizer) {
    let moved = pan.translation(in: window)
    let travel = row ? moved.x : moved.y

    switch pan.state {
    case .began:
      drag = Drag(middle: gap.divider.middle, share: share, release: gap.release(at: share))
      panes.dragging = true
      ticks.prepare()
      move(by: travel)
    case .changed: move(by: travel)
    case .ended:
      if let drag { settle(gap.release(at: gap.share(at: drag.middle + travel))) }
    default: settle(.back)
    }
  }

  private func move(by travel: Double) {
    guard let drag else { return }

    let share = gap.share(at: drag.middle + travel)
    let release = gap.release(at: share)

    pulled(min(max(travel, gap.divider.start - drag.middle), gap.divider.end - drag.middle))
    resize(to: share)

    if release != drag.release {
      self.drag?.release = release
      ticks.selectionChanged()
      ticks.prepare()
    }
  }

  private func settle(_ release: PhoneGap.Release) {
    guard let drag else { return }

    letGo()

    if case .stop(let stop) = release { resize(to: stop) } else { resize(to: drag.share) }

    if case .fill(let pane) = release { panes.fill(pane) }
  }

  private func resize(to share: Double) {
    if !gap.held { panes.resize(gap, to: share) }
  }

  func letGo() {
    guard drag != nil else { return }

    drag = nil
    panes.dragging = false
    pulled(nil)
  }

  // MARK: Menu

  private var items: [Item] {
    let sides = [gap.before, gap.after].compactMap(\.self)
    let swap = Item(title: "Swap panes", symbol: "rectangle.2.swap") { [panes, gap] in panes.swap(gap) }

    return [swap]
      + sides.filter { panes.pane($0)?.asking == nil }.map { pane in
        Item(title: "Change \(panes.name(pane))", symbol: "arrow.left.arrow.right") { [panes] in panes.ask(pane) }
      }
      + sides.map { pane in
        Item(title: "Fill with \(panes.name(pane))", symbol: "arrow.up.left.and.arrow.down.right") {
          [panes] in panes.fill(pane)
        }
      }
      + sides.map { pane in
        Item(title: "Close \(panes.name(pane))", symbol: "xmark") { [panes] in panes.close(pane) }
      }
  }

  @objc private func openMenu() {
    let accent = UIColor(Palette.accent)

    button.menu = UIMenu(
      children: items.map { item in
        UIAction(
          title: item.title,
          image: UIImage(systemName: item.symbol)?.withTintColor(accent, renderingMode: .alwaysOriginal)
        ) { _ in item.perform() }
      })
    button.performPrimaryAction()
  }

  // MARK: VoiceOver

  override var accessibilityLabel: String? {
    get {
      let before = gap.before.map(panes.name) ?? (row ? "the left panes" : "the top panes")
      let after = gap.after.map(panes.name) ?? (row ? "the right panes" : "the bottom panes")

      return "Divider between \(before) and \(after)"
    }
    set {}
  }

  override var accessibilityValue: String? {
    get { gap.held ? nil : "\(Int((share * 100).rounded())) percent" }
    set {}
  }

  override var accessibilityTraits: UIAccessibilityTraits {
    get { gap.stops.isEmpty ? .button : [.button, .adjustable] }
    set {}
  }

  override var accessibilityCustomActions: [UIAccessibilityCustomAction]? {
    get {
      items.map { item in
        UIAccessibilityCustomAction(name: item.title) { _ in
          item.perform()

          return true
        }
      }
    }
    set {}
  }

  override func accessibilityActivate() -> Bool {
    openMenu()

    return true
  }

  override func accessibilityIncrement() { step(to: gap.stops.first { $0 > share + 0.01 }) }

  override func accessibilityDecrement() { step(to: gap.stops.last { $0 < share - 0.01 }) }

  private func step(to stop: Double?) {
    if let stop { panes.resize(gap, to: stop) }
  }
}
