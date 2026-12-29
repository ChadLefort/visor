import SwiftUI
import VisorKit

struct JiraLoginFields: View {
  @Environment(AppModel.self) private var app
  let connection: JiraConnection
  @State private var form = JiraLoginForm()
  @State private var asking = false
  @State private var changing = false

  private let copy = Sentences.shared.jiraLogin

  var body: some View {
    Group { if showsForm { fields } else { actions } }
      .onChange(of: connection, initial: true) { form.show(connection) }
  }

  #if os(macOS)
    private var actions: some View {
      VStack(alignment: .leading, spacing: Space.md) {
        if let problem = form.problem { SheetNote("", problem: problem) }

        HStack(spacing: Space.sm) {
          change.buttonStyle(BoardButtonStyle())
          disconnect.buttonStyle(BoardButtonStyle())
        }
      }
    }

    private var fields: some View {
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

          if connection.connected {
            cancel.buttonStyle(BoardButtonStyle())
          } else if hasToken {
            disconnect.buttonStyle(BoardButtonStyle())
          }

          if form.work != nil { LoadingRing(size: .small) }
        }
      }
    }
  #else
    private var actions: some View {
      Section {
        if let problem = form.problem { problemRow(problem) }

        change
        disconnect
      }
      .listRowBackground(Palette.panel)
    }

    private func problemRow(_ problem: String) -> some View {
      Text(problem).font(.footnote).foregroundStyle(Palette.red)
    }

    private var fields: some View {
      Section {
        labelled(copy.address, address)
        labelled(copy.email, email)
        labelled(copy.token, token)
        tokenLink

        if let problem = form.problem { problemRow(problem) }

        Button(action: save) {
          HStack {
            Text(saveTitle)
            Spacer()
            if form.work != nil { LoadingRing(size: .small) }
          }
        }
        .disabled(!form.canSave)

        if connection.connected { cancel } else if hasToken { disconnect }
      } footer: {
        Text(copy.tokenAbout)
      }
      .listRowBackground(Palette.panel)
    }

    private func labelled(_ label: String, _ field: some View) -> some View {
      VStack(alignment: .leading, spacing: 4) {
        Text(label).font(.footnote).foregroundStyle(Palette.muted).accessibilityHidden(true)
        field.accessibilityLabel(label).onSubmit(save)
      }
    }
  #endif

  private var showsForm: Bool { changing || !connection.connected }

  private var hasToken: Bool { connection.login?.tokenSet == true }

  private var saveTitle: String {
    if form.work == .checking { return copy.checking }

    return connection.connected ? copy.save : copy.connect
  }

  private var address: some View {
    TextField(copy.address, text: $form.draft.url, prompt: Text(verbatim: copy.addressExample))
      .keyboardKeys(.url)
      .textContentType(.URL)
      .verbatimInput()
      .disabled(form.work != nil)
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

  private var change: some View { Button("Change") { changing = true }.disabled(form.work != nil) }

  private var cancel: some View {
    Button("Cancel") {
      form.reset()
      changing = false
    }
    .disabled(form.work != nil)
  }

  private var disconnect: some View {
    Button(copy.disconnect, role: .destructive) { asking = true }
      .disabled(form.work != nil)
      .confirmationDialog(copy.disconnectAsk, isPresented: $asking, titleVisibility: .visible) {
        Button(copy.disconnect, role: .destructive) { Task { await form.disconnect(app) } }
      } message: {
        Text(copy.disconnectAbout)
      }
  }

  private func save() { Task { if await form.save(app) { changing = false } } }
}
