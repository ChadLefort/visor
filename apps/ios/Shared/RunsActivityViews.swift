import AppIntents
import SwiftUI
import VisorKit
import WidgetKit

// The runs' Live Activity views, here so the widget draws them and the app's snapshot tests render them.

struct IslandMark: View {
  let size: CGFloat

  var body: some View {
    // A square of its own, since the region proposes less height than the mark wants.
    SentinelMark(glow: SurfaceColors.onBlack.accent, look: VoiceActivityAttributes.Gaze.atBars.point, halo: 2).frame(
      width: size, height: size)
  }
}

struct CompactTrailing: View {
  let state: RunsActivity

  var body: some View {
    if state.asksOwner, let lead = state.lead {
      HStack(spacing: 5) {
        Circle().fill(SurfaceColors.onBlack(lead.status.role)).frame(width: 8, height: 8)
        Text(lead.status.word).font(.caption.weight(.semibold)).foregroundStyle(SurfaceColors.onBlack(lead.status.role))
      }
    } else if state.running > 1 {
      HStack(spacing: 5) {
        StageRing(progress: state.progress, color: SurfaceColors.onBlack.accent, lineWidth: 2.5).frame(width: 18)
        Text("\(state.running)").font(.footnote.weight(.semibold)).monospacedDigit().foregroundStyle(
          SurfaceColors.onBlack.accent
        )
        .contentTransition(.numericText())
      }
    } else if let run = state.runs.first {
      StageRing(
        progress: run.progress, color: SurfaceColors.onBlack(run.status.role), number: run.ringNumber,
        symbol: run.ringSymbol,
        lineWidth: 2.5
      )
      .frame(width: 22)
    }
  }
}

struct IslandTrailing: View {
  let state: RunsActivity

  var body: some View {
    if state.asksOwner {
      EmptyView()
    } else if state.runs.count > 1 {
      if state.needs > 0 {
        Text(state.needsLine).font(.caption).foregroundStyle(SurfaceColors.onBlack.yellow)
      }
    } else if let run = state.runs.first {
      RunTime(run: run, font: .system(size: 14, weight: .semibold, design: .monospaced), width: 96)
    }
  }
}

struct IslandHeadline: View {
  let state: RunsActivity

  var body: some View {
    if state.asksOwner, let lead = state.lead {
      Text(lead.ask).font(.subheadline.weight(.semibold)).foregroundStyle(SurfaceColors.onBlack.text).lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(maxWidth: .infinity, alignment: .leading)
    } else if state.runs.count > 1 {
      // The rows left out go up here, since the island has no height for a line under three rows.
      let running = Text("\(state.running) running").font(.callout.weight(.semibold))
        .foregroundStyle(SurfaceColors.onBlack.text)
      let more = Text(state.more > 0 ? "  and \(state.more) more" : "").font(.caption)
        .foregroundStyle(SurfaceColors.onBlack.muted)

      Text("\(running)\(more)")
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
    } else if let run = state.runs.first {
      VStack(alignment: .leading, spacing: 2) {
        Text(run.title).font(.callout.weight(.semibold)).foregroundStyle(SurfaceColors.onBlack.text).lineLimit(1)

        // A chat's line would only repeat what it's doing, which shows below.
        if !run.isChat {
          Text(run.line).font(.caption.monospaced()).foregroundStyle(SurfaceColors.onBlack.muted).lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

struct IslandBody: View {
  let state: RunsActivity

  var body: some View {
    if state.asksOwner, let lead = state.lead {
      VStack(alignment: .leading, spacing: 10) {
        Text(state.detail).font(.subheadline).foregroundStyle(SurfaceColors.onBlack.muted).lineLimit(2)

        if !lead.isChat { StageBar(run: lead, color: SurfaceColors.onBlack(lead.status.role)) }

        AskButtons(run: lead, colors: .onBlack)
      }
    } else if state.runs.count > 1 {
      // One line each, so three fit the island's height.
      VStack(spacing: 6) {
        ForEach(state.runs) { run in IslandRunRow(run: run) }
      }
    } else if let run = state.runs.first {
      VStack(alignment: .leading, spacing: 6) {
        if !run.isChat { StageBar(run: run, color: SurfaceColors.onBlack.accent) }

        Doing(detail: state.detail, dot: SurfaceColors.onBlack.accent, text: SurfaceColors.onBlack.muted)

        HStack(spacing: 10) {
          Button(intent: StopRunIntent(key: run.key)) {
            ActivityButtonLabel(
              title: "Stop", tint: SurfaceColors.onBlack.red, ground: SurfaceColors.onBlack.red.opacity(0.15),
              height: 30)
          }
          .buttonStyle(.plain)
          Link(destination: DeepLink.chat(run.key).url) { ActivityButtonLabel(title: "Open", height: 30) }
        }
      }
    }
  }
}

/// Approve, which unlocks the phone first, for an approval; Reply, which opens the conversation with
/// its composer ready, since an intent can't take text; and Open.
private struct AskButtons: View {
  let run: RunsActivity.Run
  let colors: SurfaceColors

  var body: some View {
    HStack(spacing: 10) {
      if run.status == .approval {
        Button(intent: ApproveIntent(key: run.key)) {
          ActivityButtonLabel(title: "Approve", tint: colors.onAccent, ground: colors.accent, height: 32)
        }
        .buttonStyle(.plain)
      }

      Link(destination: DeepLink.reply(run.key).url) {
        ActivityButtonLabel(title: "Reply", tint: colors.text, ground: colors.button, height: 32)
      }
      Link(destination: DeepLink.chat(run.key).url) {
        ActivityButtonLabel(title: "Open", tint: colors.text, ground: colors.button, height: 32)
      }
    }
  }
}

/// How long a run has gone, ticking on its own between pushes.
private struct RunTime: View {
  let run: RunsActivity.Run
  var font: Font = .caption.monospaced()
  var width: CGFloat = 64

  var body: some View {
    Text(timerInterval: run.started...Date.distantFuture, countsDown: false)
      .font(font).monospacedDigit().foregroundStyle(SurfaceColors.onBlack(run.status.role))
      .lineLimit(1)
      .multilineTextAlignment(.trailing)
      .frame(maxWidth: width, alignment: .trailing)
  }
}

/// What the run is doing now, after a dot in its color.
private struct Doing: View {
  let detail: String
  let dot: Color
  let text: Color

  var body: some View {
    HStack(spacing: 8) {
      Circle().fill(dot).frame(width: 7, height: 7)
      Text(detail).font(.subheadline).foregroundStyle(text).lineLimit(1)
    }
  }
}

/// One run among several in the island: its ring, title and stage on one line, and its time or what
/// it needs.
private struct IslandRunRow: View {
  let run: RunsActivity.Run

  var body: some View {
    HStack(spacing: 10) {
      StageRing(progress: run.progress, color: SurfaceColors.onBlack(run.status.role)).frame(width: 20, height: 20)
      let title = Text(run.title).foregroundStyle(SurfaceColors.onBlack.text)
      let stage = Text(" · \(run.status.needsOwner && !run.isChat ? run.key : run.stage)")
        .foregroundStyle(SurfaceColors.onBlack.muted)

      Text("\(title)\(stage)").font(.subheadline).lineLimit(1)
      Spacer(minLength: 4)

      if run.status == .running {
        RunTime(run: run)
      } else {
        Text(run.status.word).font(.caption.weight(.semibold)).foregroundStyle(SurfaceColors.onBlack(run.status.role))
      }
    }
  }
}

/// One run among several: its ring, title, key and stage, and its time or what it needs.
private struct LockScreenRunRow: View {
  let run: RunsActivity.Run
  let colors: SurfaceColors

  var body: some View {
    let tint = colors(run.status.role)

    HStack(spacing: 10) {
      StageRing(progress: run.progress, color: tint, track: colors.track).frame(width: 22, height: 22)

      VStack(alignment: .leading, spacing: 0) {
        Text(run.title).font(.subheadline.weight(.medium)).foregroundStyle(colors.text).lineLimit(1)
        Text(run.line).font(.caption2.monospaced()).foregroundStyle(colors.muted).lineLimit(1)
      }

      Spacer(minLength: 4)

      if run.status == .running {
        RunTime(run: run).foregroundStyle(tint)
      } else if run.status == .approval {
        Button(intent: ApproveIntent(key: run.key)) { Text("Approve") }
          .font(.caption.weight(.semibold)).tint(tint)
      } else {
        Text(run.status.word).font(.caption.weight(.semibold)).foregroundStyle(tint)
      }
    }
    .padding(.vertical, 2)
  }
}

/// The Lock Screen, in the theme: one run with its stages, the run waiting on the owner with what it
/// needs, or each run with its ring. In StandBy it's `StandByActivity` on black.
struct ActivityLockScreen: View {
  let state: RunsActivity
  @Environment(\.isActivityFullscreen) private var fullscreen

  var body: some View {
    if fullscreen {
      // The default background blends with the bezel and lets StandBy scale it larger.
      StandByActivity(state: state).activityBackgroundTint(nil)
    } else {
      content.padding(16).activityBackgroundTint(Palette.panel.opacity(0.85))
    }
  }

  @ViewBuilder private var content: some View {
    if state.runs.count > 1 {
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 10) {
          SentinelMark(look: VoiceActivityAttributes.Gaze.atBars.point).frame(width: 26)
          Text(state.running > 0 ? "\(state.running) running" : "Visor").font(.headline).foregroundStyle(Palette.text)
          Spacer()

          if state.needs > 0 {
            Text(state.needsLine).font(.caption).foregroundStyle(Palette.yellow)
          }
        }

        ForEach(state.runs) { run in
          LockScreenRunRow(run: run, colors: .theme)
        }

        MoreRuns(count: state.more, color: Palette.muted)
      }
    } else if let run = state.runs.first {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 12) {
          SentinelMark(look: VoiceActivityAttributes.Gaze.atBars.point).frame(width: 36)

          VStack(alignment: .leading, spacing: 2) {
            Text(run.status.needsOwner ? run.ask : run.title).font(.headline).foregroundStyle(Palette.text)
              .lineLimit(1)

            if !run.isChat {
              Text(run.line).font(.caption.monospaced()).foregroundStyle(Palette.muted).lineLimit(1)
            }
          }

          Spacer(minLength: 4)

          if run.status == .running {
            RunTime(run: run, font: .subheadline.weight(.semibold).monospaced()).foregroundStyle(Palette.accent)
          } else {
            Text(run.status.word).font(.caption.weight(.semibold)).foregroundStyle(SurfaceColors.theme(run.status.role))
          }
        }

        if !run.isChat { StageBar(run: run, color: SurfaceColors.theme(run.status.role), track: Palette.panelDark) }

        if run.status == .running {
          HStack(spacing: 10) {
            Doing(detail: state.detail, dot: Palette.accent, text: Palette.muted)
            Spacer(minLength: 4)
            Button(intent: StopRunIntent(key: run.key)) { Label("Stop", systemImage: "stop.fill") }
              .font(.caption.weight(.semibold)).tint(Palette.red)
          }
        } else if run.status.needsOwner {
          Text(state.detail).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
          AskButtons(run: run, colors: .theme)
        } else {
          Text(state.detail).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
        }
      }
    } else {
      HStack(spacing: 12) {
        SentinelMark().frame(width: 30)
        Text(state.detail).font(.subheadline).foregroundStyle(Palette.muted)
      }
    }
  }
}
