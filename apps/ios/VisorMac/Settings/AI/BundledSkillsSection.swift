import SwiftUI
import VisorKit

struct BundledSkillsSection: View {
  @Environment(AppModel.self) private var app
  let checks: [SkillCheck]
  let onInstalled: () async -> Void
  @State private var working = false
  @State private var replacing: SkillCheck?

  var body: some View {
    let outdated = checks.filter { $0.status == .outdated }
    let missing = checks.filter { $0.status == .missing }
    let rows = outdated + missing + checks.filter(\.isBlocked)

    if !rows.isEmpty {
      Section {
        ForEach(rows) { skill in
          HStack(spacing: Space.md) {
            SettingsLabel(title: skill.name, detail: detail(skill))

            Button(skill.isBlocked ? "Replace…" : skill.status == .outdated ? "Update" : "Install") {
              if skill.isBlocked { replacing = skill } else { install([skill]) }
            }
          }
        }
      } header: {
        HStack(spacing: Space.xs) {
          Text("Bundled skills")
          Spacer(minLength: Space.md)

          if outdated.count > 1 { Button("Update all (\(outdated.count))") { install(outdated) } }
          if missing.count > 1 { Button("Install all (\(missing.count))") { install(missing) } }
        }
      } footer: {
        Text("Copies Visor and your CLI carry that your skills directory doesn't have, or has an older one of.")
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(working)
      .confirmationDialog(
        "Replace \(replacing?.name ?? "")?",
        isPresented: Binding(get: { replacing != nil }, set: { if !$0 { replacing = nil } }),
        titleVisibility: .visible, presenting: replacing
      ) { skill in
        Button("Replace", role: .destructive) { install([skill], replacing: true) }
      } message: { skill in
        Text("The current \(skill.name) is deleted for good and replaced with Visor's bundled copy.")
      }
    }
  }

  private func detail(_ skill: SkillCheck) -> String {
    if skill.isBlocked {
      return skill.error.map { "Unreadable: \($0)" } ?? "A folder or file with this name exists without a SKILL.md."
    }

    return Capabilities.summary(skill.description)
  }

  private func install(_ skills: [SkillCheck], replacing: Bool = false) {
    working = true

    Task {
      _ = await app.attempt("Couldn't install \(skills.count == 1 ? skills[0].name : "the bundled skills")") {
        try await $0.installSetupSkills(skills.map(\.name), replacing: replacing)
      }

      await onInstalled()
      working = false
    }
  }
}
