import UIKit

@MainActor
protocol TranscriptLayoutOwner: AnyObject {
  func id(at index: Int) -> String?
  func keepsInPlace(_ frame: CGRect) -> Bool
}

final class TranscriptLayout: UICollectionViewLayout {
  private struct Key: Hashable {
    let id: String
    let width: Int
  }

  weak var owner: TranscriptLayoutOwner?
  private let spacing: CGFloat = 18
  private let insets = UIEdgeInsets(top: 12, left: 16, bottom: 31, right: 16)
  private var heights: [Key: CGFloat] = [:]
  private var estimates: [Key: CGFloat] = [:]
  private var replaced: [Int: CGFloat] = [:]
  private var measured: (total: CGFloat, count: Int) = (0, 0)
  private var frames: [CGRect] = []
  private var contentHeight: CGFloat = 0

  private var rowWidth: CGFloat { max(0, (collectionView?.bounds.width ?? 0) - insets.left - insets.right) }

  private var estimate: CGFloat { measured.count == 0 ? 96 : measured.total / CGFloat(measured.count) }

  private func key(_ index: Int) -> Key? {
    owner?.id(at: index).map { Key(id: $0, width: Int(rowWidth.rounded())) }
  }

  func frame(_ index: Int) -> CGRect? { frames.indices.contains(index) ? frames[index] : nil }

  func forget(_ ids: Set<String>) {
    guard !ids.isEmpty else { return }

    heights = heights.filter { !ids.contains($0.key.id) }
  }

  func resize(_ index: Int, to height: CGFloat) {
    guard frames.indices.contains(index) else { return }

    let original = attributes(index)
    let preferred = attributes(index)

    preferred.size.height = height

    guard shouldInvalidateLayout(forPreferredLayoutAttributes: preferred, withOriginalAttributes: original) else {
      return
    }

    invalidateLayout(
      with: invalidationContext(forPreferredLayoutAttributes: preferred, withOriginalAttributes: original))
  }

  override func prepare() {
    super.prepare()

    let count = collectionView.map { $0.numberOfSections > 0 ? $0.numberOfItems(inSection: 0) : 0 } ?? 0
    let width = rowWidth
    var y = insets.top
    var drawn = false

    frames.removeAll(keepingCapacity: true)

    for index in 0..<count {
      let height = key(index).map(height) ?? estimate

      if height > 0 && drawn { y += spacing }

      frames.append(CGRect(x: insets.left, y: y, width: width, height: height))

      if height > 0 {
        y += height
        drawn = true
      }
    }

    contentHeight = count == 0 ? 0 : y + insets.bottom
  }

  // oxlint-disable-next-line visor/comments
  // A row keeps the estimate it was first given until it is measured: estimates that followed the running average
  // moved every unmeasured row above the screen, and so the screen, each time a row came on.
  private func height(_ key: Key) -> CGFloat {
    if let height = heights[key] ?? estimates[key] { return height }

    let height = estimate

    estimates[key] = height

    return height
  }

  override var collectionViewContentSize: CGSize {
    CGSize(width: collectionView?.bounds.width ?? 0, height: contentHeight)
  }

  override func layoutAttributesForElements(in rect: CGRect) -> [UICollectionViewLayoutAttributes]? {
    var low = 0
    var high = frames.count

    while low < high {
      let middle = (low + high) / 2

      if frames[middle].maxY < rect.minY { low = middle + 1 } else { high = middle }
    }

    var found: [UICollectionViewLayoutAttributes] = []

    for index in low..<frames.count {
      guard frames[index].minY <= rect.maxY else { break }

      found.append(attributes(index))
    }

    return found
  }

  override func layoutAttributesForItem(at indexPath: IndexPath) -> UICollectionViewLayoutAttributes? {
    frames.indices.contains(indexPath.item) ? attributes(indexPath.item) : nil
  }

  private func attributes(_ index: Int) -> UICollectionViewLayoutAttributes {
    let attributes = UICollectionViewLayoutAttributes(forCellWith: IndexPath(item: index, section: 0))

    attributes.frame = frames[index]

    return attributes
  }

  override func shouldInvalidateLayout(forBoundsChange newBounds: CGRect) -> Bool {
    newBounds.width != collectionView?.bounds.width
  }

  override func shouldInvalidateLayout(
    forPreferredLayoutAttributes preferred: UICollectionViewLayoutAttributes,
    withOriginalAttributes original: UICollectionViewLayoutAttributes
  ) -> Bool {
    let index = preferred.indexPath.item

    guard let key = key(index), let frame = frame(index) else { return false }

    let height = preferred.size.height
    let old = heights[key] ?? frame.height

    if heights[key] == nil {
      measured.total += height
      measured.count += 1
    }

    heights[key] = height

    guard abs(height - old) > 0.25 else { return false }

    replaced[index] = old

    return true
  }

  override func invalidationContext(
    forPreferredLayoutAttributes preferred: UICollectionViewLayoutAttributes,
    withOriginalAttributes original: UICollectionViewLayoutAttributes
  ) -> UICollectionViewLayoutInvalidationContext {
    let context = super.invalidationContext(forPreferredLayoutAttributes: preferred, withOriginalAttributes: original)
    let index = preferred.indexPath.item
    let replacing = replaced.removeValue(forKey: index)

    guard let frame = frame(index), owner?.keepsInPlace(frame) == true else { return context }

    let old = replacing ?? frame.height
    let new = preferred.size.height
    let gap: CGFloat = (old > 0) == (new > 0) ? 0 : new > 0 ? spacing : -spacing

    context.contentOffsetAdjustment.y += new - old + gap

    return context
  }
}
