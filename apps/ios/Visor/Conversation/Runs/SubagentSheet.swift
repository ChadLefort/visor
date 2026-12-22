import SwiftUI
import VisorKit

struct SubagentSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.windowVisibility) private var window
  @Environment(\.dismiss) private var dismiss
  @State private var feed: SubagentFeed

  init(agent: StageAgent) { _feed = State(initialValue: SubagentFeed(agent: agent)) }

  var body: some View {
    let current = feed.current(model)

    NavigationStack {
      SubagentTranscript(feed: feed)
        .inlineBarTitle()
        .barItems {
          ToolbarItem(placement: .barClose) {
            Button("Close", systemImage: "xmark") { dismiss() }
          }
          ToolbarItem(placement: .principal) {
            VStack(spacing: 1) {
              HStack(spacing: 5) {
                SubagentIcon(icon: current.icon, role: current.role, color: current.color, size: 14)
                Text(current.name)
                  .font(.headline)
                  .foregroundStyle(Palette.named(current.tone))
                  .lineLimit(1)
              }
              Text(feed.subtitle(model))
                .font(.caption2)
                .foregroundStyle(Palette.muted)
                .lineLimit(1)
            }
          }
        }
    }
    .environment(\.mediaClient, .resolved(model.client))
    .task(id: feed.pollKey(model)) { await feed.poll(model, in: window, model.client.map { app.queries(for: $0) }) }
    .presentsArtifacts()
    .keepsTranscriptRows()
    .drawer([.large])
  }
}
