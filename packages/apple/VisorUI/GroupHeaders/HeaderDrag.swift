import SwiftUI

@MainActor
final class HeaderFrames {
  private var frames: [String: CGRect] = [:]
  private var hidden: [String: CGRect] = [:]

  func set(_ id: String, _ frame: CGRect) { frames[id] = frame }

  func hide(_ id: String) { hidden[id] = frames.removeValue(forKey: id) }

  // oxlint-disable-next-line visor/comments -- onGeometryChange doesn't fire for a header that comes back unmoved, so it takes back its old frame or its landing stays gone
  func show(_ id: String) {
    if frames[id] == nil { frames[id] = hidden.removeValue(forKey: id) }
  }

  func id(at point: CGPoint) -> String? {
    frames.filter { $0.value.contains(point) }.min { abs($0.value.midY - point.y) < abs($1.value.midY - point.y) }?.key
  }
}

struct HeldHeader: Equatable {
  let id: String
  let at: CGPoint
  let over: String?
}

struct HeaderLift {
  let moved: (CGPoint?) -> Void
  let dropped: (CGPoint) -> Bool
}

nonisolated private enum HeaderBar {
  static let radius = Space.md
  #if os(macOS)
    static let side = Space.xs
    static let height: CGFloat = 44
  #else
    static let side = Space.md
    static let height = headerPlusSize + 2 * Space.headingGap
  #endif
}

struct HeaderLanding {
  let id: String
  let frames: HeaderFrames
  let held: HeldHeader?
}

extension HeaderLift {
  init(
    _ id: String, frames: HeaderFrames, held: Binding<HeldHeader?>, accepts: @escaping (String) -> Bool,
    drop: @escaping (String) -> Void
  ) {
    self.init(
      moved: { point in
        held.wrappedValue = point.map {
          HeldHeader(id: id, at: $0, over: frames.id(at: $0).flatMap { accepts($0) ? $0 : nil })
        }
      },
      dropped: { point in
        guard let target = frames.id(at: point), accepts(target) else { return false }

        drop(target)

        return true
      })
  }
}

extension View {
  func headerLanding(_ landing: HeaderLanding?) -> some View {
    onGeometryChange(for: CGRect.self) {
      let frame = $0.frame(in: .global)

      return frame.insetBy(dx: 0, dy: min(0, (frame.height - HeaderBar.height) / 2))
    } action: {
      if let landing { landing.frames.set(landing.id, $0) }
    }
    .onAppear { if let landing { landing.frames.show(landing.id) } }
    .onDisappear { if let landing { landing.frames.hide(landing.id) } }
    .headerBar(landing.map { $0.held?.over == $0.id } == true ? Palette.accent.opacity(0.18) : .clear)
  }

  func headerBar(_ color: Color) -> some View {
    background {
      RoundedRectangle(cornerRadius: HeaderBar.radius, style: .continuous)
        .fill(color)
        .padding(.horizontal, -HeaderBar.side)
        .frame(minHeight: HeaderBar.height)
    }
  }
}

struct HeldHeaderPreview<Label: View>: View {
  let held: HeldHeader
  @ViewBuilder let label: Label

  var body: some View {
    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin

      label
        .padding(10)
        .background(Palette.panel, in: .rect(cornerRadius: HeaderBar.radius, style: .continuous))
        .shadow(color: .black.opacity(0.3), radius: 8, y: 4)
        .position(x: held.at.x - origin.x, y: held.at.y - origin.y)
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
