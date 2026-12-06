import SwiftUI
import VisorKit

@MainActor
final class HeaderFrames {
  private var frames: [String: CGRect] = [:]

  func set(_ path: String, _ frame: CGRect) { frames[path] = frame }

  func forget(_ path: String) { frames[path] = nil }

  func path(at point: CGPoint) -> String? { frames.first { $0.value.contains(point) }?.key }
}

struct HeldProject: Equatable {
  let project: Project
  let at: CGPoint
  let over: String?
}

struct HeldProjectPreview: View {
  let held: HeldProject

  var body: some View {
    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin

      HStack(spacing: 8) {
        ProjectIcon(project: held.project)
        Text(held.project.name).font(.body.weight(.medium)).foregroundStyle(Palette.text)
      }
      .padding(10)
      .background(Palette.panel, in: .rect(cornerRadius: 12))
      .shadow(color: .black.opacity(0.3), radius: 8, y: 4)
      .position(x: held.at.x - origin.x, y: held.at.y - origin.y)
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
