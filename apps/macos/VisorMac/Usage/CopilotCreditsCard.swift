import SwiftUI
import VisorKit

struct CopilotCreditsCard: View {
  let credits: CopilotCredits

  var body: some View {
    if !credits.models.isEmpty {
      UsageDailyChart(
        title: CopilotCredits.title, days: credits.days, series: credits.series, look: .bars,
        format: UsageLabels.credits, height: 180)
    }

    UsageSource(note: credits.note)
  }
}
