import SwiftUI
import VisorKit

struct SuggestedCrons: View {
  let customize: (CronTemplate) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      Text("No crons yet. Switch one of these on to run it on its schedule, or make your own.")
        .font(.desk(.body)).foregroundStyle(Palette.muted)

      CronLines {
        ForEach(CronTemplate.all) { template in SuggestedCron(template: template) { customize(template) } }
      }
    }
  }
}

private struct SuggestedCron: View {
  @Environment(AppModel.self) private var app
  let template: CronTemplate
  let customize: () -> Void
  @State private var creating = false

  var body: some View {
    let discord = app.dashboard?.discord?.home == true

    CronLineShell(
      title: template.name, prompt: template.prompt,
      enabled: Binding(get: { creating }, set: { if $0 { create(discord: discord) } }), when: template.summary,
      next: "Suggested"
    ) {
      Text(template.name)
      if discord { CronNoteMark(note: .postsToDiscord) }
    } runs: {
      EmptyView()
    } actions: {
      Button("Customize", systemImage: "pencil", action: customize).buttonStyle(BoardButtonStyle())
        .accessibilityLabel("Customize \(template.name)")
    }
    .disabled(creating)
  }

  private func create(discord: Bool) {
    creating = true

    Task {
      defer { creating = false }

      let made: Void? = await app.attempt("Couldn't turn on \(template.name)") {
        try await $0.saveCron(nil, CronDraft(template, discord: discord ? .channel : .off).body(for: nil))
      }

      if made != nil { await app.refresh() }
    }
  }
}
