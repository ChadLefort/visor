import SwiftUI
import VisorKit

extension CopilotCredits {
  static let title = "Your Copilot credits"

  var series: [UsageSeries] {
    models.enumerated().map { index, model in
      UsageSeries(name: model.name, tone: UsageTone.at(index), values: model.daily)
    }
  }
}
