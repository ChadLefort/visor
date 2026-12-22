import SwiftUI
import VisorKit

struct LinkStartSection: View {
  @Environment(AppModel.self) private var app
  let shared: String?
  @State private var typed: String?
  @State private var code = ""
  @State private var submission = Submission()

  private var address: String { (typed ?? shared ?? "").trimmingCharacters(in: .whitespaces) }

  var body: some View {
    Section {
      LabeledContent {
        TextField(
          "Address", text: Binding(get: { typed ?? shared ?? "" }, set: { typed = $0 }),
          prompt: Text(verbatim: "https://visor.example.com")
        )
        .labelsHidden()
        .boardField()
        .frame(width: 320)
      } label: {
        Text("This Visor's address")
        Text("How the others reach it, over HTTPS.")
      }

      LabeledContent {
        HStack(spacing: Space.sm) {
          TextField("Invite code", text: $code, prompt: Text("From the instance that leads"))
            .labelsHidden()
            .boardField()
            .frame(width: 240)
            .onSubmit(join)

          Button("Join", action: join)
            .buttonStyle(BoardButtonStyle())
            .disabled(submission.sending || address.isEmpty || trimmedCode.isEmpty)
        }
      } label: {
        Text("Join a group")

        if let problem = submission.problem { Text(problem).foregroundStyle(Palette.red) }
      }

      LinkInviteRow(title: "Start a group here", address: address)
    } header: {
      Text(Linking.words.title)
    } footer: {
      Text(Linking.words.about)
    }
  }

  private var trimmedCode: String { code.trimmingCharacters(in: .whitespacesAndNewlines) }

  private func join() {
    guard !address.isEmpty, !trimmedCode.isEmpty, !submission.sending else { return }

    submission.run {
      try await app.homeClient?.joinLink(code: trimmedCode, origin: address)
      await app.refresh()
    }
  }
}
