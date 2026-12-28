import SwiftUI
import VisorKit

struct CopilotCreditsSection: View {
  let credits: CopilotCredits

  var body: some View {
    if !credits.models.isEmpty {
      UsageChartSection(
        title: CopilotCredits.title, days: credits.days, series: credits.series, look: .bars,
        format: UsageLabels.credits, height: 150, note: credits.note)
    } else if let note = credits.note {
      Section(CopilotCredits.title) {
        Text(note).font(.subheadline).foregroundStyle(Palette.muted)
      }
      .listRowBackground(Palette.panel)
    }
  }
}
