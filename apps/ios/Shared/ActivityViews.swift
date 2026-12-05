import SwiftUI
import VisorKit

func needCountText(_ count: Int) -> String {
  "\(count) need\(count == 1 ? "s" : "") you"
}

extension RunsActivity {
  var asksOwner: Bool { lead?.status.needsOwner == true }

  var islandMarkSize: CGFloat { runs.count > 1 && !asksOwner ? 30 : 44 }

  var needsLine: String { needCountText(needs) }
}

extension RunsActivity.Run {
  /// "TEST-428 · Implement", or a chat's "Working", since its generated key means nothing to read.
  var line: String { placed(isChat ? stage : "\(key) · \(stage)") }

  var hasLine: Bool { !isChat || instance != nil }

  func placed(_ text: String) -> String { instance.map { "\($0.name) · \(text)" } ?? text }

  var openLink: DeepLink {
    if let pane { return .rex(session: pane.session, block: pane.block) }

    return instance.map { .linked(key, instance: $0.url) } ?? .chat(key)
  }

  var replyLink: DeepLink { instance.map { .linked(key, instance: $0.url) } ?? .reply(key) }

  var ask: String {
    let name = isChat ? title : key

    if pane != nil, status.needsOwner { return "\(name) needs you" }

    return switch status {
    case .approval: "\(name) is ready for \(stage)"
    case .question: "\(name) asks a question"
    case .blocked: "\(name) is blocked in \(stage)"
    default: title
    }
  }

  var ringNumber: Int? { isChat ? nil : stageIndex + 1 }
  var ringSymbol: String? { pane != nil ? "apple.terminal.fill" : isChat ? "bubble.left.fill" : nil }
}

struct StageRing: View {
  let progress: Double
  let color: Color
  var track: Color = SurfaceColors.onBlack.track
  var number: Int?
  var symbol: String?
  var textColor: Color = SurfaceColors.onBlack.text
  var lineWidth: CGFloat = 3

  var body: some View {
    ZStack {
      Circle().stroke(track, lineWidth: lineWidth)
      Circle().trim(from: 0, to: progress)
        .stroke(color, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
        .rotationEffect(.degrees(-90))

      if let number {
        Text("\(number)").font(.system(size: 9, weight: .semibold, design: .monospaced)).foregroundStyle(textColor)
          .minimumScaleFactor(0.6)
      } else if let symbol {
        Image(systemName: symbol).font(.system(size: 8, weight: .semibold)).foregroundStyle(textColor)
      }
    }
    .padding(lineWidth / 2)
    .aspectRatio(1, contentMode: .fit)
    .accessibilityHidden(true)
  }
}

struct StageBar: View {
  let run: RunsActivity.Run
  let color: Color
  var track: Color = SurfaceColors.onBlack.track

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

struct RunTime: View {
  let run: RunsActivity.Run
  let color: Color
  var font: Font = .caption.monospaced()
  var width: CGFloat = 64

  var body: some View {
    Text(timerInterval: run.started...Date.distantFuture, countsDown: false)
      .font(font).monospacedDigit().foregroundStyle(color)
      .lineLimit(1)
      .multilineTextAlignment(.trailing)
      .frame(maxWidth: width, alignment: .trailing)
  }
}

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

struct ActivityButtonLabel: View {
  let title: String
  var tint: Color = SurfaceColors.onBlack.text
  var ground: Color = SurfaceColors.onBlack.button
  var height: CGFloat = 36

  var body: some View {
    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(tint).lineLimit(1)
      .frame(maxWidth: .infinity, minHeight: height)
      .background(ground, in: .capsule)
  }
}

struct StandByActivity: View {
  let state: RunsActivity

  var body: some View {
    HStack(spacing: 14) {
      VStack(spacing: 6) {
        MascotMark(glow: SurfaceColors.onBlack.accent, look: MascotMark.lookingRight, halo: 2.5)
          .frame(
            width: 70, height: 70)

        if state.needs > 0 {
          Text(state.needsLine).font(.caption.weight(.semibold))
            .foregroundStyle(SurfaceColors.onBlack.yellow)
        } else {
          Text("\(state.running) running").font(.caption.weight(.semibold)).foregroundStyle(
            SurfaceColors.onBlack.accent)
        }
      }

      VStack(alignment: .leading, spacing: 6) {
        Text(Date.now, style: .time).font(.system(size: 32, weight: .bold)).monospacedDigit()
          .foregroundStyle(SurfaceColors.onBlack.text).minimumScaleFactor(0.6).lineLimit(1)

        ForEach(state.runs) { run in
          HStack(spacing: 10) {
            StageRing(progress: run.progress, color: SurfaceColors.onBlack(run.status.role), lineWidth: 4).frame(
              width: 30, height: 30)
            Text("\(run.title) · \(run.status.needsOwner ? run.status.word : run.stage)").font(.title3)
              .foregroundStyle(SurfaceColors.onBlack.muted).lineLimit(1)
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
