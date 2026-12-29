import SwiftUI
import VisorKit

struct JiraLoginFields: View {
  @Environment(AppModel.self) private var app
  let connection: JiraConnection
  @State private var form = JiraLoginForm()
  @State private var asking = false

  private let copy = Sentences.shared.jiraLogin

  #if os(macOS)
    var body: some View {
      VStack(alignment: .leading, spacing: Space.md) {
        Group {
          SheetField(label: copy.address) { address.boardField() }
          SheetField(label: copy.email) { email.boardField() }

          VStack(alignment: .leading, spacing: Space.xs) {
            SheetField(label: copy.token) { token.boardField(mono: true) }

            HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
              SheetNote(copy.tokenAbout)
              Spacer(minLength: Space.sm)
              tokenLink.font(.desk(.caption, weight: .medium)).fixedSize()
            }
          }
        }
        .onSubmit(save)

        if let problem = form.problem { SheetNote("", problem: problem) }

        HStack(spacing: Space.sm) {
          Button(saveTitle, action: save)
            .buttonStyle(BoardButtonStyle(prominent: true))
            .disabled(!form.canSave)

          if hasToken { disconnect.buttonStyle(BoardButtonStyle()) }

          if form.work != nil { LoadingRing(size: .small) }
        }
      }
    }
  #else
    var body: some View {
      Section {
        address.onSubmit(save)
        email.onSubmit(save)
        token.onSubmit(save)
        tokenLink

        if let problem = form.problem { Text(problem).font(.footnote).foregroundStyle(Palette.red) }

        Button(action: save) {
          HStack {
            Text(saveTitle)
            Spacer()
            if form.work != nil { LoadingRing(size: .small) }
          }
        }
        .disabled(!form.canSave)

        if hasToken { disconnect }
      } footer: {
        Text(copy.tokenAbout)
      }
      .listRowBackground(Palette.panel)
    }
  #endif

  private var hasToken: Bool { connection.login?.tokenSet == true }

  private var saveTitle: String {
    if form.work == .checking { return copy.checking }

    return hasToken ? copy.save : copy.connect
  }

  private var address: some View {
    TextField(copy.address, text: $form.draft.url, prompt: Text(verbatim: copy.addressExample))
      .keyboardKeys(.url)
      .textContentType(.URL)
      .verbatimInput()
      .disabled(form.work != nil)
      .onChange(of: connection, initial: true) { form.show(connection) }
  }

  private var email: some View {
    TextField(copy.email, text: $form.draft.email, prompt: Text(verbatim: copy.emailExample))
      .keyboardKeys(.email)
      .textContentType(.emailAddress)
      .verbatimInput()
      .disabled(form.work != nil)
  }

  private var token: some View {
    SecureField(
      copy.token, text: $form.draft.token,
      prompt: Text(form.draft.keepsToken(of: connection.login) ? copy.tokenSaved : copy.token)
    )
    .verbatimInput()
    .disabled(form.work != nil)
  }

  private var tokenLink: some View {
    Link(destination: copy.tokenUrl) { Label(copy.tokenLink, systemImage: "arrow.up.right") }
  }

  private var disconnect: some View {
    Button(copy.disconnect, systemImage: "powerplug", role: .destructive) { asking = true }
      .disabled(form.work != nil)
      .confirmationDialog(copy.disconnectAsk, isPresented: $asking, titleVisibility: .visible) {
        Button(copy.disconnect, role: .destructive) { Task { await form.disconnect(app) } }
      } message: {
        Text(copy.disconnectAbout)
      }
  }

  private func save() { Task { await form.save(app) } }
}
