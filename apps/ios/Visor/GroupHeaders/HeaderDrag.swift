import SwiftUI

@MainActor
final class HeaderFrames {
  private var frames: [String: CGRect] = [:]

  func set(_ id: String, _ frame: CGRect) { frames[id] = frame }

  func forget(_ id: String) { frames[id] = nil }

  func id(at point: CGPoint) -> String? { frames.first { $0.value.contains(point) }?.key }
}

struct HeldHeader: Equatable {
  let id: String
  let at: CGPoint
  let over: String?
}

nonisolated private let landingHeight = headerPlusSize + 12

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

      return frame.insetBy(dx: 0, dy: min(0, (frame.height - landingHeight) / 2))
    } action: {
      if let landing { landing.frames.set(landing.id, $0) }
    }
    .onDisappear { if let landing { landing.frames.forget(landing.id) } }
    .background {
      Capsule()
        .fill(landing.map { $0.held?.over == $0.id } == true ? Palette.accent.opacity(0.18) : .clear)
        .padding(.horizontal, -8)
        .frame(minHeight: landingHeight)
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
        .background(Palette.panel, in: .rect(cornerRadius: 12))
        .shadow(color: .black.opacity(0.3), radius: 8, y: 4)
        .position(x: held.at.x - origin.x, y: held.at.y - origin.y)
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
