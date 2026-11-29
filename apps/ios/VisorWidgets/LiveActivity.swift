import ActivityKit
import SwiftUI
import VisorKit
import WidgetKit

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
          IslandMark(size: state.islandMarkSize)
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
        MascotMark(glow: SurfaceColors.onBlack.accent, look: MascotMark.lookingRight, halo: 1.5)
          .frame(width: 22)
      } compactTrailing: {
        CompactTrailing(state: state)
      } minimal: {
        ZStack {
          StageRing(progress: state.progress, color: Self.tint(state), lineWidth: 2.5)
          MascotMark(glow: SurfaceColors.onBlack.accent).frame(width: 12)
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
