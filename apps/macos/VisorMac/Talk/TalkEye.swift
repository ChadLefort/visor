import SwiftUI
import VisorKit

struct TalkEye: View {
  let phase: MascotModel.Phase
  let levels: [Float]
  let size: CGFloat
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var eye = MascotEye()
  @State private var lid = 0

  var body: some View {
    let recent = levels.suffix(4)
    let level = CGFloat(recent.reduce(0, +)) / CGFloat(max(1, recent.count))
    let voiced = phase == .listening || phase == .speaking

    MascotMark(look: eye.look, halo: 0, lid: lid)
      .showingArt(size)
      .shadow(color: .black.opacity(0.5), radius: size * 0.2, y: size * 0.12)
      .scaleEffect(still || !voiced ? 1 : 1 + level * 0.04)
      .animation(.easeOut(duration: 0.12), value: level)
      .task(id: Gaze(phase: phase, still: still)) {
        guard !still else { return eye.look(0, 0) }

        switch phase {
        case .listening, .speaking: await eye.wander(scanning: false)
        case .thinking: await eye.wander(scanning: true)
        case .starting, .ready, .failed, .microphoneOff, .resting: eye.look(0, 0)
        }
      }
      .task(id: still) { await blink() }
  }

  private struct Gaze: Equatable {
    let phase: MascotModel.Phase
    let still: Bool
  }

  private func blink() async {
    defer { lid = 0 }

    guard !still else { return }

    while !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(Int.random(in: 2800...5600)))

      guard !Task.isCancelled else { return }

      let rows = MascotLayer.lensRows

      for row in stride(from: 2, through: rows, by: 2) {
        lid = row
        try? await Task.sleep(for: .milliseconds(12))
      }

      lid = rows
      try? await Task.sleep(for: .milliseconds(50))

      for row in stride(from: rows - 2, through: 0, by: -2) {
        lid = row
        try? await Task.sleep(for: .milliseconds(14))
      }

      lid = 0
    }
  }
}

struct TalkRowMark: View {
  var glows = true

  static let size: CGFloat = 25

  var body: some View {
    StillMascot(size: MascotLayer.canvas(showing: Self.size), glows: glows)
      .frame(width: Self.size, height: Self.size)
  }
}

extension MascotLayer {
  static func canvas(showing art: CGFloat) -> CGFloat { art * 64 / span }

  private static let span: CGFloat = {
    let cells = body.flatMap { $0.cells }
    let across = (cells.map(\.x).max() ?? 63) - (cells.map(\.x).min() ?? 0)
    let down = (cells.map(\.y).max() ?? 63) - (cells.map(\.y).min() ?? 0)

    return CGFloat(max(across, down) + 1)
  }()
}

extension View {
  func showingArt(_ art: CGFloat) -> some View {
    let canvas = MascotLayer.canvas(showing: art)

    return frame(width: canvas, height: canvas).frame(width: art, height: art)
  }
}

extension MascotModel {
  var talkLevels: [Float] {
    switch phase {
    case .listening, .thinking, .speaking:
      let count = Float(levels.count)

      return levels.enumerated().map { index, level in
        level * pow(sin(.pi * (Float(index) + 0.5) / count), 0.7)
      }
    case .starting, .ready, .resting, .failed, .microphoneOff:
      return VoiceLevels.resting
    }
  }
}

extension MascotModel.Phase {
  var barColor: Color {
    switch self {
    case .listening: Palette.text
    case .speaking: Palette.accent
    case .starting, .ready, .thinking, .resting, .failed, .microphoneOff: Palette.dim
    }
  }
}
