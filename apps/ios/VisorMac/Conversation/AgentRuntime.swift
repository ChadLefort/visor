import SwiftUI
import VisorKit

struct AgentRuntime: View {
  @Environment(AppModel.self) private var app
  let agent: StageAgent

  var body: some View {
    HStack(spacing: Space.xs) {
      if let reference = agent.model {
        HStack(spacing: 5) {
          ProviderMark(provider: String(reference.prefix { $0 != "/" }), size: 12)
          Text(name(reference))
        }
      }

      if let thinking = agent.thinking, thinking != ThinkingLevel.off.rawValue {
        HStack(spacing: Space.xxs) {
          Image(systemName: "brain")
          Text(thinking.capitalized)
        }
        .foregroundStyle(Palette.purple)
      }
    }
    .task { if app.catalog.models.isEmpty, !app.catalog.loading { await app.catalog.load() } }
  }

  private func name(_ reference: String) -> String {
    app.catalog.models.first { $0.reference == reference }?.shortName
      ?? reference.split(separator: "/", maxSplits: 1).last.map(String.init) ?? reference
  }
}
