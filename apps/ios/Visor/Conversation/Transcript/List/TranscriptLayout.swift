import UIKit

@MainActor
protocol TranscriptLayoutOwner: AnyObject {
  func id(at index: Int) -> String?
  func keepsInPlace(_ frame: CGRect) -> Bool
}

final class TranscriptLayout: UICollectionViewLayout {
  weak var owner: TranscriptLayoutOwner?
  private let rows = TranscriptRowFrames(top: 12, side: 16, bottom: 31, keepsWidths: true)
  private var replaced: [Int: CGFloat] = [:]

  private var across: CGFloat { collectionView?.bounds.width ?? 0 }

  func frame(_ index: Int) -> CGRect? { rows.frame(index) }

  func forget(_ ids: Set<String>) { rows.forget(ids) }

  func resize(_ index: Int, to height: CGFloat) {
    guard rows.frame(index) != nil else { return }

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

    rows.place(count: count, across: across) { [owner] in owner?.id(at: $0) }
  }

  override var collectionViewContentSize: CGSize { CGSize(width: across, height: rows.height) }

  override func layoutAttributesForElements(in rect: CGRect) -> [UICollectionViewLayoutAttributes]? {
    rows.indexes(from: rect.minY, to: rect.maxY).map(attributes)
  }

  override func layoutAttributesForItem(at indexPath: IndexPath) -> UICollectionViewLayoutAttributes? {
    rows.frame(indexPath.item) == nil ? nil : attributes(indexPath.item)
  }

  private func attributes(_ index: Int) -> UICollectionViewLayoutAttributes {
    let attributes = UICollectionViewLayoutAttributes(forCellWith: IndexPath(item: index, section: 0))

    attributes.frame = rows.frames[index]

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

    guard let old = rows.measure(index, id: owner?.id(at: index), across: across, as: preferred.size.height) else {
      return false
    }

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

    guard let frame = rows.frame(index), owner?.keepsInPlace(frame) == true else { return context }

    context.contentOffsetAdjustment.y += rows.growth(from: replacing ?? frame.height, to: preferred.size.height)

    return context
  }
}
