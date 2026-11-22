import ActivityKit
import SwiftUI
import VisorKit
import WidgetKit

/// Asking Visor from the Action button: Sentinel with its glow and its bars in the Dynamic Island,
/// in the phases and colors of the app's Sentinel screen, with what was heard or said under them.
/// The eye looks at the bars while the owner talks, scans while Visor thinks and glows while it
/// speaks. A tap opens Sentinel.
struct VoiceLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: VoiceActivityAttributes.self) { context in
      let _ = ThemeStore.shared.reload()

      VoiceLockScreen(state: context.state)
        .activityBackgroundTint(Palette.panel.opacity(0.85))
        .activitySystemActionForegroundColor(Palette.accent)
        .widgetURL(DeepLink.sentinel.url)
    } dynamicIsland: { context in
      let state = context.state

      ThemeStore.shared.reload()

      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          VoiceMark(state: state).frame(width: 52).padding(.leading, 6).padding(.top, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(state.phase.label).font(.caption.weight(.semibold)).foregroundStyle(Self.color(state))
            .padding(.trailing, 6).padding(.top, 6)
        }
        DynamicIslandExpandedRegion(.center) {
          Bars(
            levels: state.levels, color: Self.color(state), dashed: state.phase == .thinking, width: 5, spacing: 4,
            height: 30
          )
          .padding(.top, 8)
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(state.line).font(.subheadline)
            .foregroundStyle(state.phase == .speaking ? OnBlack.text : OnBlack.muted)
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 8)
            .padding(.bottom, 6)
        }
      } compactLeading: {
        VoiceMark(state: state).frame(width: 22)
      } compactTrailing: {
        Bars(
          levels: Array(state.levels.suffix(5)), color: Self.color(state), dashed: state.phase == .thinking, width: 3,
          spacing: 2, height: 16)
      } minimal: {
        VoiceMark(state: state).frame(width: 20)
      }
      .widgetURL(DeepLink.sentinel.url)
      .keylineTint(OnBlack.accent)
    }
  }

  /// The bars' and the phase's color on the island's black.
  static func color(_ state: VoiceActivityAttributes.ContentState) -> Color {
    switch state.phase {
    case .speaking: OnBlack.accent
    case .listening: OnBlack.text
    case .thinking, .done: OnBlack.muted
    }
  }
}

/// Sentinel where the content says it looks, glowing brighter while it speaks. With Reduce Motion
/// it doesn't scan.
private struct VoiceMark: View {
  let state: VoiceActivityAttributes.ContentState
  var glow: Color = OnBlack.accent
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    SentinelMark(
      glow: glow, look: still && state.phase == .thinking ? .zero : state.look.point,
      halo: state.phase == .speaking ? 3.5 : 2)
  }
}

struct VoiceLockScreen: View {
  let state: VoiceActivityAttributes.ContentState

  var body: some View {
    HStack(spacing: 14) {
      VoiceMark(state: state, glow: Palette.accent).frame(width: 44)

      VStack(alignment: .leading, spacing: 8) {
        HStack {
          Text("Visor").font(.headline).foregroundStyle(Palette.text)
          Spacer()
          Text(state.phase.label).font(.caption.weight(.semibold)).foregroundStyle(color)
        }

        Bars(levels: state.levels, color: color, dashed: state.phase == .thinking, width: 5, spacing: 4, height: 22)

        Text(state.line).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(2)
      }
    }
    .padding(16)
  }

  // The theme's own colors, since the Lock Screen follows it.
  private var color: Color {
    switch state.phase {
    case .speaking: Palette.accent
    case .listening: Palette.text
    case .thinking, .done: Palette.muted
    }
  }
}
