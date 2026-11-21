import ActivityKit
import AppIntents
import SwiftUI
import VisorKit
import WidgetKit

/// The running item: its title, its stage among its stages and how long it's been going. In the
/// Dynamic Island it shrinks to the mark and the stage; expanded, it adds Stop.
struct VisorLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: VisorActivityAttributes.self) { context in
      LockScreenActivity(attributes: context.attributes, state: context.state)
        .activityBackgroundTint(Palette.panel.opacity(0.85))
        .activitySystemActionForegroundColor(Palette.accent)
        .widgetURL(DeepLink.chat(context.attributes.key).url)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          SentinelMark().frame(width: 34).padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          if context.state.status == .running {
            Text(context.state.started, style: .timer).font(.caption.monospacedDigit()).foregroundStyle(Palette.muted)
              .frame(width: 56)
          }
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(spacing: 2) {
            Text(context.attributes.title).font(.subheadline.weight(.semibold)).lineLimit(1)
            Text(context.state.stage).font(.caption).foregroundStyle(Palette.accent)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          ActivityActions(key: context.attributes.key, state: context.state)
        }
      } compactLeading: {
        SentinelMark().frame(width: 20)
      } compactTrailing: {
        Text(context.state.stage).font(.caption2.weight(.semibold)).foregroundStyle(color(context.state)).lineLimit(1)
          .frame(maxWidth: 64)
      } minimal: {
        SentinelMark().frame(width: 18)
      }
      .widgetURL(DeepLink.chat(context.attributes.key).url)
      .keylineTint(Palette.accent)
    }
  }

  private func color(_ state: VisorActivityAttributes.ContentState) -> Color {
    switch state.status {
    case .running: Palette.accent
    case .blocked: Palette.red
    default: Palette.yellow
    }
  }
}

struct LockScreenActivity: View {
  let attributes: VisorActivityAttributes
  let state: VisorActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 10) {
        SentinelMark().frame(width: 30)
        Text("Visor").font(.headline).foregroundStyle(Palette.text)
        Spacer()
        if state.status == .running {
          Text(state.started, style: .timer).font(.caption.monospacedDigit()).foregroundStyle(Palette.muted)
            .multilineTextAlignment(.trailing)
        } else {
          Text(label).font(.caption.weight(.semibold))
            .foregroundStyle(state.status == .blocked ? Palette.red : Palette.yellow)
        }
      }

      HStack(spacing: 8) {
        if state.status == .running {
          ProgressView().controlSize(.small).tint(Palette.accent)
        }
        Text(attributes.title).font(.subheadline.weight(.medium)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer()
        Text(state.stage).font(.subheadline).foregroundStyle(Palette.muted)
      }

      HStack(spacing: 3) {
        ForEach(0..<state.stageCount, id: \.self) { index in
          Capsule()
            .fill(
              index < state.stageIndex
                ? Palette.accent : index == state.stageIndex ? Palette.accent.opacity(0.5) : Palette.panelDark
            )
            .frame(height: 5)
        }
      }

      if state.status != .running {
        ActivityActions(key: attributes.key, state: state)
      }
    }
    .padding(16)
  }

  private var label: String {
    switch state.status {
    case .approval: "Needs approval"
    case .blocked: "Blocked"
    case .question: "Question"
    default: "Done"
    }
  }
}

/// Stop while it runs; Approve once it waits on the owner. Both unlock the phone first.
struct ActivityActions: View {
  let key: String
  let state: VisorActivityAttributes.ContentState

  var body: some View {
    HStack {
      Text(state.detail).font(.caption).foregroundStyle(Palette.muted).lineLimit(2)
      Spacer()
      if state.status == .running {
        Button(intent: StopRunIntent(key: key)) { Label("Stop", systemImage: "stop.fill") }
          .tint(Palette.red)
      } else if state.status == .approval {
        Button(intent: ApproveIntent(key: key)) { Text("Approve") }
          .tint(Palette.accent)
      }
    }
    .font(.caption.weight(.semibold))
  }
}
