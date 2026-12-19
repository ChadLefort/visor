import SwiftUI
import UIKit

@Observable
final class TranscriptScroll {
  fileprivate(set) var atLatest = true
  fileprivate(set) var userScrolling = false
  fileprivate(set) var typingVisible = true
  @ObservationIgnored fileprivate weak var owner: TranscriptController?

  func toLatest() { owner?.toLatest() }
}

struct RowChange: Equatable {
  let id: String
  let apply: (() -> Void) -> Void

  func callAsFunction(_ body: () -> Void) { apply(body) }

  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}

extension EnvironmentValues {
  @Entry var rowChange: RowChange?
}

struct TranscriptList<Entry: Identifiable & Equatable, Cell: View>: UIViewControllerRepresentable
where Entry.ID == String {
  let entries: [Entry]
  let scroll: TranscriptScroll
  let insets: EdgeInsets
  let tapped: () -> Void
  @ViewBuilder let cell: (Entry) -> Cell

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIViewController(context: Context) -> TranscriptController { TranscriptController(scroll: scroll) }

  func updateUIViewController(_ controller: TranscriptController, context: Context) {
    let shown = context.coordinator.take(entries)
    let byId = context.coordinator.entries

    controller.tapped = tapped
    controller.content = { id in byId[id].map { AnyView(cell($0)) } ?? AnyView(EmptyView()) }
    controller.inset(top: insets.top, bottom: insets.bottom, animation: context.transaction.animation)
    controller.show(shown.ids, changed: shown.changed)
  }

  final class Coordinator {
    private(set) var entries: [String: Entry] = [:]

    func take(_ next: [Entry]) -> (ids: [String], changed: Set<String>) {
      var ids: [String] = []
      var byId: [String: Entry] = [:]
      var changed = Set<String>()

      ids.reserveCapacity(next.count)

      for entry in next where byId[entry.id] == nil {
        byId[entry.id] = entry
        ids.append(entry.id)

        if let old = entries[entry.id], old != entry { changed.insert(entry.id) }
      }

      entries = byId

      return (ids, changed)
    }
  }
}

final class TranscriptController: UIViewController, UICollectionViewDelegate, UIGestureRecognizerDelegate,
  TranscriptLayoutOwner
{
  var tapped: () -> Void = {}
  var content: (String) -> AnyView = { _ in AnyView(EmptyView()) }
  private let scroll: TranscriptScroll
  private let layout = TranscriptLayout()
  private lazy var collection = TranscriptCollectionView(frame: .zero, collectionViewLayout: layout)
  private var dataSource: UICollectionViewDiffableDataSource<Int, String>?
  private var ids: [String] = []
  private var waiting: (ids: [String], changed: Set<String>)?
  private var following = true
  private var jumping = false
  private var toTop = false
  private let near: CGFloat = 8

  init(scroll: TranscriptScroll) {
    self.scroll = scroll
    super.init(nibName: nil, bundle: nil)
    scroll.owner = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func loadView() {
    let root = UIView()

    layout.owner = self
    collection.frame = root.bounds
    collection.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    collection.backgroundColor = .clear
    // oxlint-disable-next-line visor/comments -- UIKit scroll views ignore SwiftUI scrollEdgeEffectStyle
    // A UIKit scroll view doesn't take SwiftUI's .scrollEdgeEffectStyle, and its automatic style draws a hard band
    // under the bars.
    collection.topEdgeEffect.style = .soft
    collection.bottomEdgeEffect.style = .soft
    collection.contentInsetAdjustmentBehavior = .never
    collection.alwaysBounceVertical = true
    collection.keyboardDismissMode = .onDrag
    collection.selfSizingInvalidation = .enabledIncludingConstraints
    collection.allowsSelection = false
    collection.accessibilityIdentifier = "transcript"
    collection.delegate = self
    collection.laidOut = { [weak self] in self?.laidOut() }

    // oxlint-disable-next-line visor/comments
    // A row draws at its own height and says when that changes, so a cell sized before its content settled is
    // sized again rather than drawing over the next row.
    let registration = UICollectionView.CellRegistration<TranscriptCell, String> { [weak self] cell, _, id in
      guard let self else { return }

      cell.representedID = id
      cell.contentConfiguration = UIHostingConfiguration {
        self.content(id)
          .id(id)
          .environment(\.rowChange, RowChange(id: id) { [weak self] in self?.change(id, $0) })
          .fixedSize(horizontal: false, vertical: true)
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height
          } action: { [weak self, weak cell] height in
            self?.resized(cell, id, to: height)
          }
      }
      .margins(.all, 0)
      .minSize(width: 0, height: 0)
    }

    dataSource = UICollectionViewDiffableDataSource(collectionView: collection) { view, indexPath, id in
      view.dequeueConfiguredReusableCell(using: registration, for: indexPath, item: id)
    }

    let tap = UITapGestureRecognizer(target: self, action: #selector(tap))

    tap.cancelsTouchesInView = false
    tap.delaysTouchesEnded = false
    tap.delegate = self
    collection.addGestureRecognizer(tap)
    root.addSubview(collection)
    view = root
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    view.setNeedsLayout()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    applyWaiting()
  }

  @objc private func tap() { tapped() }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
  ) -> Bool { true }

  func show(_ next: [String], changed: Set<String>) {
    guard next != (waiting?.ids ?? ids) || !changed.isEmpty else { return }

    waiting = (next, (waiting?.changed ?? []).union(changed))
    applyWaiting()
  }

  // oxlint-disable-next-line visor/comments
  // Rows wait while the list is off screen, as behind a full-screen cover, so no cell is reused under what it presents.
  private func applyWaiting() {
    guard let waiting, let dataSource, collection.window != nil, collection.bounds.width > 0 else { return }

    self.waiting = nil

    let wasEmpty = ids.isEmpty
    let anchors = following ? [] : visibleAnchors()
    let next = Set(waiting.ids)
    let shown = Set(ids)
    let reconfigured = waiting.changed.filter { next.contains($0) && shown.contains($0) }
    let visible = Set(collection.indexPathsForVisibleItems.compactMap { id(at: $0.item) })
    var snapshot = NSDiffableDataSourceSnapshot<Int, String>()

    snapshot.appendSections([0])
    snapshot.appendItems(waiting.ids)
    snapshot.reconfigureItems(Array(reconfigured))
    layout.forget(reconfigured.subtracting(visible))
    ids = waiting.ids
    UIView.performWithoutAnimation {
      dataSource.apply(snapshot, animatingDifferences: false)

      if wasEmpty && following && !waiting.ids.isEmpty {
        layout.prepare()
        pin()
      }

      collection.layoutIfNeeded()
    }

    if following {
      pin()
    } else {
      restore(anchors)
    }
  }

  private func resized(_ cell: UICollectionViewCell?, _ id: String, to height: CGFloat) {
    guard let cell, let path = collection.indexPath(for: cell), self.id(at: path.item) == id else { return }

    layout.resize(path.item, to: rounded(height))
  }

  private func rounded(_ height: CGFloat) -> CGFloat {
    let scale = max(1, collection.traitCollection.displayScale)

    return (height * scale).rounded(.up) / scale
  }

  // oxlint-disable-next-line visor/comments
  // A row that changes its own height does it here. The list takes its new layout at once and only the cells' layers
  // ease there: animating the layout in a UIKit block also animates the views SwiftUI draws the row with, which slide.
  private func change(_ id: String, _ body: () -> Void) {
    guard let index = ids.firstIndex(of: id), !collection.isTracking, !collection.isDecelerating,
      let cell = collection.cellForItem(at: IndexPath(item: index, section: 0)), let old = layout.frame(index)
    else {
      withAnimation(Motion.unfold, body)

      return
    }

    let offset = collection.contentOffset.y

    withAnimation(nil, body)

    let height = rounded(
      cell.contentView.systemLayoutSizeFitting(
        CGSize(width: old.width, height: UIView.layoutFittingCompressedSize.height),
        withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel
      ).height)

    jumping = true
    UIView.performWithoutAnimation {
      layout.resize(index, to: height)
      collection.layoutIfNeeded()
      place(offset)
    }
    jumping = false
    following = distanceToBottom <= near
    updateAtLatest()

    guard let new = layout.frame(index) else { return }

    let grown = new.maxY - old.maxY
    let shift = collection.contentOffset.y - offset

    for case let moved as TranscriptCell in collection.visibleCells {
      guard let item = collection.indexPath(for: moved)?.item else { continue }

      moved.ease(moved: (item > index ? grown : 0) - shift, from: item == index ? old.height : nil)
    }
  }

  func id(at index: Int) -> String? { ids.indices.contains(index) ? ids[index] : nil }

  private var topEdge: CGFloat { -collection.adjustedContentInset.top }

  private var bottomEdge: CGFloat {
    max(topEdge, collection.contentSize.height + collection.adjustedContentInset.bottom - collection.bounds.height)
  }

  private var distanceToBottom: CGFloat { bottomEdge - collection.contentOffset.y }

  private func place(_ y: CGFloat) {
    let clamped = min(max(y, topEdge), bottomEdge)

    if abs(collection.contentOffset.y - clamped) > 0.25 { collection.contentOffset.y = clamped }
  }

  private func pin() { place(bottomEdge) }

  func keepsInPlace(_ frame: CGRect) -> Bool {
    !following && !toTop && frame.minY < collection.contentOffset.y + collection.adjustedContentInset.top - 0.5
  }

  private func visibleAnchors() -> [(id: String, y: CGFloat)] {
    let top = collection.contentOffset.y + collection.adjustedContentInset.top

    return collection.indexPathsForVisibleItems.map(\.item).sorted().compactMap { index in
      guard let id = id(at: index), let frame = layout.frame(index), frame.maxY > top else { return nil }

      return (id, frame.minY - collection.contentOffset.y)
    }
  }

  private func restore(_ anchors: [(id: String, y: CGFloat)]) {
    for anchor in anchors {
      guard let index = ids.firstIndex(of: anchor.id), let frame = layout.frame(index) else { continue }

      place(frame.minY - anchor.y)

      return
    }
  }

  private func laidOut() {
    if following && !jumping && !collection.isTracking { pin() }

    updateAtLatest()
  }

  func inset(top: CGFloat, bottom: CGFloat, animation: Animation?) {
    let next = UIEdgeInsets(top: top, left: 0, bottom: bottom, right: 0)

    guard collection.contentInset != next else { return }

    let change = {
      self.collection.contentInset = next
      self.collection.verticalScrollIndicatorInsets = next

      if self.following && !self.jumping { self.pin() }
    }

    if let animation {
      UIView.animate(animation, changes: change)
    } else {
      change()
    }
  }

  func toLatest() {
    following = true
    toTop = false
    updateAtLatest()

    guard abs(distanceToBottom) > 0.25 else {
      jumping = false

      return
    }

    jumping = true
    collection.setContentOffset(CGPoint(x: collection.contentOffset.x, y: bottomEdge), animated: true)
  }

  private func updateAtLatest() {
    let atLatest = following || distanceToBottom <= near

    if scroll.atLatest != atLatest { scroll.atLatest = atLatest }
  }

  private func settle() {
    if scroll.userScrolling { scroll.userScrolling = false }

    following = distanceToBottom <= near

    if following { pin() }

    updateAtLatest()
  }

  func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
    following = false
    jumping = false
    toTop = false

    if !scroll.userScrolling { scroll.userScrolling = true }
  }

  func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
    if !decelerate { settle() }
  }

  func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { settle() }

  func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) {
    jumping = false

    if following { pin() }

    updateAtLatest()
  }

  func scrollViewShouldScrollToTop(_ scrollView: UIScrollView) -> Bool {
    following = false
    jumping = false
    toTop = true
    updateAtLatest()

    return true
  }

  func scrollViewDidScrollToTop(_ scrollView: UIScrollView) { toTop = false }

  func scrollViewDidScroll(_ scrollView: UIScrollView) { updateAtLatest() }

  func collectionView(
    _ collectionView: UICollectionView, willDisplay cell: UICollectionViewCell, forItemAt indexPath: IndexPath
  ) {
    if (cell as? TranscriptCell)?.representedID == "partial-reply", !scroll.typingVisible {
      scroll.typingVisible = true
    }
  }

  func collectionView(
    _ collectionView: UICollectionView, didEndDisplaying cell: UICollectionViewCell, forItemAt indexPath: IndexPath
  ) {
    guard (cell as? TranscriptCell)?.representedID == "partial-reply" else { return }

    let stillVisible = collectionView.visibleCells.contains {
      ($0 as? TranscriptCell)?.representedID == "partial-reply"
    }

    if scroll.typingVisible != stillVisible { scroll.typingVisible = stillVisible }
  }
}

private final class TranscriptCollectionView: UICollectionView {
  // oxlint-disable-next-line visor/comments
  // The list runs under the bars and the composer, whose room the content insets keep. A hosted row would also take
  // the safe area where its cell sits and draw its content that much lower, over the next row.
  override var safeAreaInsets: UIEdgeInsets { .zero }

  var laidOut: () -> Void = {}

  override func layoutSubviews() {
    super.layoutSubviews()
    laidOut()
  }
}

private final class TranscriptCell: UICollectionViewCell {
  var representedID: String?

  override init(frame: CGRect) {
    super.init(frame: frame)
    clipsToBounds = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func prepareForReuse() {
    super.prepareForReuse()
    layer.removeAnimation(forKey: "ease.position")
    layer.removeAnimation(forKey: "ease.height")
  }

  func ease(moved: CGFloat, from height: CGFloat?) {
    let grown = height.map { bounds.height - $0 } ?? 0

    add("position.y", from: -(moved + grown / 2), key: "ease.position")

    if grown != 0 { add("bounds.size.height", from: -grown, key: "ease.height") }
  }

  private func add(_ path: String, from offset: CGFloat, key: String) {
    guard offset != 0 else { return }

    let spring = CASpringAnimation(perceptualDuration: Motion.unfoldDuration, bounce: 0)

    spring.keyPath = path
    spring.isAdditive = true
    spring.fromValue = offset
    spring.toValue = 0
    spring.duration = spring.settlingDuration
    layer.add(spring, forKey: key)
  }

  override func preferredLayoutAttributesFitting(
    _ attributes: UICollectionViewLayoutAttributes
  ) -> UICollectionViewLayoutAttributes {
    guard let fitted = attributes.copy() as? UICollectionViewLayoutAttributes else { return attributes }

    let size = contentView.systemLayoutSizeFitting(
      CGSize(width: attributes.size.width, height: UIView.layoutFittingCompressedSize.height),
      withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel)
    let scale = max(1, traitCollection.displayScale)

    fitted.size.height = (size.height * scale).rounded(.up) / scale

    return fitted
  }
}
