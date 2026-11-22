import SwiftUI
import VisorKit

/// Colors for what's drawn on black: the Dynamic Island, which stays black on every theme, and
/// StandBy. A dark theme's own colors read there; a light theme's text and muted are dark, so they
/// give way to One Dark's, and its hues are lifted toward white.
enum OnBlack {
  private static var light: Bool { ThemeStore.shared.theme.light }

  private static func lifted(_ color: Color) -> Color { light ? color.mix(with: .white, by: 0.45) : color }

  static var text: Color { light ? Color(hex: 0xECEEF2) : Palette.text }
  static var muted: Color { light ? Color(hex: 0xAFB6C5) : Palette.muted }
  static var accent: Color { lifted(Palette.accent) }
  static var yellow: Color { lifted(Palette.yellow) }
  static var red: Color { lifted(Palette.red) }
  /// The empty part of a ring or a stage bar.
  static let track = Color.white.opacity(0.16)
  /// A quiet button's ground.
  static let button = Color.white.opacity(0.1)

  static func color(_ status: ActivityStatus) -> Color {
    switch status {
    case .running, .reply: accent
    case .approval, .question: yellow
    case .blocked: red
    case .done, .other: muted
    }
  }
}

extension ActivityStatus {
  /// The word the island shows for what the owner's asked to do.
  var word: String {
    switch self {
    case .approval: "Approve"
    case .question: "Reply"
    case .blocked: "Blocked"
    case .running: "Running"
    case .reply: "Unread"
    case .done, .other: "Done"
    }
  }
}

extension RunsActivity.Run {
  /// "TEST-428 · Implement", or a chat's "Working", since its generated key means nothing to read.
  var line: String { isChat ? stage : "\(key) · \(stage)" }

  /// What the island says a run waiting on the owner is ready for, like "TEST-429 is ready for Review".
  var ask: String {
    let name = isChat ? title : key

    return switch status {
    case .approval: "\(name) is ready for \(stage)"
    case .question: "\(name) asks a question"
    case .blocked: "\(name) is blocked in \(stage)"
    default: title
    }
  }

  /// A ticket's ring says the stage it's in; a chat's shows a chat bubble, since it has no stages.
  var ringNumber: Int? { isChat ? nil : stageIndex + 1 }
  var ringSymbol: String? { isChat ? "bubble.left.fill" : nil }
}

/// A run's ring, filled stage by stage, with the stage it's in, or a chat's bubble, when there's room.
struct StageRing: View {
  let progress: Double
  let color: Color
  var track: Color = OnBlack.track
  var number: Int?
  var symbol: String?
  var lineWidth: CGFloat = 3

  var body: some View {
    ZStack {
      Circle().stroke(track, lineWidth: lineWidth)
      Circle().trim(from: 0, to: progress)
        .stroke(color, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
        .rotationEffect(.degrees(-90))

      if let number {
        Text("\(number)").font(.system(size: 9, weight: .semibold, design: .monospaced)).foregroundStyle(OnBlack.text)
          .minimumScaleFactor(0.6)
      } else if let symbol {
        Image(systemName: symbol).font(.system(size: 8, weight: .semibold)).foregroundStyle(OnBlack.text)
      }
    }
    .padding(lineWidth / 2)
    .aspectRatio(1, contentMode: .fit)
    .accessibilityHidden(true)
  }
}

/// A run's stages as segments: those done full, the one it's in dimmed, the rest empty.
struct StageBar: View {
  let run: RunsActivity.Run
  let color: Color
  var track: Color = OnBlack.track

  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<run.stageCount, id: \.self) { index in
        Capsule()
          .fill(index < run.stageIndex ? color : index == run.stageIndex ? color.opacity(0.55) : track)
          .frame(height: 5)
      }
    }
    .accessibilityElement()
    .accessibilityLabel("Stage \(run.stageIndex + 1) of \(run.stageCount), \(run.stage)")
  }
}

/// The quiet line under the rows when there are more runs than rows, like "and 2 more".
struct MoreRuns: View {
  let count: Int
  let color: Color

  var body: some View {
    if count > 0 {
      Text("and \(count) more").font(.caption).foregroundStyle(color).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// A Live Activity's button: filled for the one to press, quiet for the rest.
struct ActivityButtonLabel: View {
  let title: String
  var tint: Color = OnBlack.text
  var ground: Color = OnBlack.button
  var height: CGFloat = 36

  var body: some View {
    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(tint).lineLimit(1)
      .frame(maxWidth: .infinity, minHeight: height)
      .background(ground, in: .capsule)
  }
}

/// The runs in StandBy, when the phone charges on its side: Sentinel big with what waits on the
/// owner under it, then the time and each run with its ring. It's sized like the Lock Screen
/// presentation, which StandBy scales up to fill the screen; the system dims it, red at night.
struct StandByActivity: View {
  let state: RunsActivity

  var body: some View {
    HStack(spacing: 14) {
      VStack(spacing: 6) {
        SentinelMark(glow: OnBlack.accent, look: CGPoint(x: 3, y: 0), halo: 2.5).frame(width: 70, height: 70)

        if state.needs > 0 {
          Text("\(state.needs) need\(state.needs == 1 ? "s" : "") you").font(.caption.weight(.semibold))
            .foregroundStyle(OnBlack.yellow)
        } else {
          Text("\(state.running) running").font(.caption.weight(.semibold)).foregroundStyle(OnBlack.accent)
        }
      }

      VStack(alignment: .leading, spacing: 6) {
        Text(Date.now, style: .time).font(.system(size: 32, weight: .bold)).monospacedDigit()
          .foregroundStyle(OnBlack.text).minimumScaleFactor(0.6).lineLimit(1)

        ForEach(state.runs) { run in
          HStack(spacing: 10) {
            StageRing(progress: run.progress, color: OnBlack.color(run.status), lineWidth: 4).frame(
              width: 30, height: 30)
            Text("\(run.title) · \(run.status.needsOwner ? run.status.word : run.stage)").font(.title3)
              .foregroundStyle(OnBlack.muted).lineLimit(1)
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
