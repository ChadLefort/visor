import SwiftUI
import VisorKit

struct SuggestedCrons: View {
  let customize: (CronTemplate) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      SuggestedCronsNote()

      ForEach(CronTemplate.all) { template in SuggestedCron(template: template) { customize(template) } }
    }
  }
}

struct SuggestedCronsNote: View {
  var body: some View {
    Text("No crons yet. Switch one of these on, or make your own with New cron.")
      .font(.system(size: 14)).foregroundStyle(Palette.muted)
  }
}

private struct SuggestedCron: View {
  @Environment(AppModel.self) private var app
  let template: CronTemplate
  let customize: () -> Void
  @State private var creating = false

  var body: some View {
    let discord = app.dashboard?.discord?.home == true

    CronCardShell(
      name: template.name, prompt: template.prompt,
      enabled: Binding(get: { creating }, set: { if $0 { create(discord: discord) } })
    ) {
      Text(template.summary)
      Text("Suggested")
      if discord { CronNoteLabel(note: .postsToDiscord) }
    } footer: {
      Text("Switch it on to run it on this schedule.").font(.system(size: 13)).foregroundStyle(Palette.dim)
        .frame(minHeight: 32)
      Spacer(minLength: Space.md)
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
