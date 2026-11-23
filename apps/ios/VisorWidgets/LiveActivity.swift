import ActivityKit
import SwiftUI
import VisorKit
import WidgetKit

/// Every run in one Live Activity, a ticket's or a chat's turn. In the Dynamic Island, compact,
/// Sentinel looks toward a ring that fills stage by stage, a chat's with a bubble, or toward the
/// count and one ring when several run, or the word for what a run needs; expanded, the run with
/// its stages, its time and Stop, each run with its own ring, or what the run waiting on the owner
/// needs with Approve, Reply and Open. The island is black on every theme; the Lock Screen follows
/// the theme, and StandBy shows it on black, big.
struct VisorLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: VisorActivityAttributes.self) { context in
      let _ = ThemeStore.shared.reload()

      ActivityLockScreen(state: context.state)
        .activitySystemActionForegroundColor(Palette.accent)
        .widgetURL(Self.link(context.state))
    } dynamicIsland: { context in
      let state = context.state

      ThemeStore.shared.reload()

      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          IslandMark(size: state.runs.count > 1 && !state.asksOwner ? 30 : 44)
            .padding(.leading, 6)
        }
        DynamicIslandExpandedRegion(.trailing) {
          IslandTrailing(state: state).padding(.trailing, 6)
        }
        DynamicIslandExpandedRegion(.center) {
          IslandHeadline(state: state).dynamicIsland(verticalPlacement: .belowIfTooWide)
        }
        DynamicIslandExpandedRegion(.bottom) {
          IslandBody(state: state).padding(.horizontal, 6)
        }
      } compactLeading: {
        SentinelMark(glow: SurfaceColors.onBlack.accent, look: VoiceActivityAttributes.Gaze.atBars.point, halo: 1.5)
          .frame(width: 22)
      } compactTrailing: {
        CompactTrailing(state: state)
      } minimal: {
        ZStack {
          StageRing(progress: state.progress, color: Self.tint(state), lineWidth: 2.5)
          SentinelMark(glow: SurfaceColors.onBlack.accent).frame(width: 12)
        }
      }
      .widgetURL(Self.link(state))
      .keylineTint(Self.tint(state))
    }
  }

  static func tint(_ state: RunsActivity) -> Color {
    state.lead.map { SurfaceColors.onBlack($0.status.role) } ?? SurfaceColors.onBlack.accent
  }

  static func link(_ state: RunsActivity) -> URL {
    if state.asksOwner, let lead = state.lead { return DeepLink.chat(lead.key).url }

    if state.runs.count == 1, let run = state.runs.first { return DeepLink.chat(run.key).url }

    return (state.needs > 0 ? DeepLink.needs : DeepLink.home).url
  }
}
