import ActivityKit
import SwiftUI
import WidgetKit

/// Asking Visor from the Action button: Sentinel and its bars in the Dynamic Island, moving with the
/// owner's voice and then Visor's, with what was heard or said under them. A tap opens Sentinel.
struct VoiceLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: VoiceActivityAttributes.self) { context in
      VoiceLockScreen(state: context.state)
        .activityBackgroundTint(Palette.panel.opacity(0.85))
        .activitySystemActionForegroundColor(Palette.accent)
        .widgetURL(URL(string: "visor://sentinel"))
    } dynamicIsland: { context in
      let state = context.state

      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          SentinelMark().frame(width: 40).padding(.leading, 6).padding(.top, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(Self.phase(state)).font(.caption.weight(.semibold)).foregroundStyle(Self.color(state))
            .padding(.trailing, 6).padding(.top, 6)
        }
        DynamicIslandExpandedRegion(.center) {
          Bars(
            levels: state.levels, color: Self.color(state), dashed: state.phase == "thinking", width: 6, spacing: 4,
            height: 30
          )
          .padding(.top, 8)
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(state.line).font(.subheadline).foregroundStyle(Palette.text).lineLimit(2)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 8)
            .padding(.bottom, 6)
        }
      } compactLeading: {
        SentinelMark().frame(width: 22)
      } compactTrailing: {
        Bars(
          levels: Array(state.levels.suffix(5)), color: Self.color(state), dashed: state.phase == "thinking", width: 3,
          spacing: 2, height: 16)
      } minimal: {
        SentinelMark().frame(width: 20)
      }
      .widgetURL(URL(string: "visor://sentinel"))
      .keylineTint(Palette.accent)
    }
  }

  static func phase(_ state: VoiceActivityAttributes.ContentState) -> String {
    switch state.phase {
    case "listening": "Listening"
    case "thinking": "Thinking"
    case "speaking": "Speaking"
    default: "Done"
    }
  }

  static func color(_ state: VoiceActivityAttributes.ContentState) -> Color {
    state.phase == "speaking" ? Palette.accent : state.phase == "listening" ? Palette.text : Palette.muted
  }
}

struct VoiceLockScreen: View {
  let state: VoiceActivityAttributes.ContentState

  var body: some View {
    HStack(spacing: 14) {
      SentinelMark().frame(width: 44)

      VStack(alignment: .leading, spacing: 8) {
        HStack {
          Text("Visor").font(.headline).foregroundStyle(Palette.text)
          Spacer()
          Text(VoiceLiveActivity.phase(state)).font(.caption.weight(.semibold)).foregroundStyle(
            VoiceLiveActivity.color(state))
        }

        Bars(
          levels: state.levels, color: VoiceLiveActivity.color(state), dashed: state.phase == "thinking", width: 5,
          spacing: 4, height: 22)

        Text(state.line).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(2)
      }
    }
    .padding(16)
  }
}
