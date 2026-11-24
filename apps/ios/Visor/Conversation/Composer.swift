import PhotosUI
import SwiftUI
import VisorKit

/// The conversation's composer. At rest it's a slim dock: attach, dictate and write, with a circle
/// beside it back to the latest message once the transcript is scrolled up. Writing opens a card: the
/// field on top, then attach and the model and rings as chips along its bottom, the mic and Send at
/// its right, and `/` commands and `@` mentions above it. A `!` typed first runs what follows as a
/// shell command, as on the web, until its chip is tapped. It folds back once the field is empty and
/// put away.
struct Composer: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Binding var text: String
  var focused: FocusState<Bool>.Binding
  /// Whether the card is open rather than resting as the dock, which the screen above it reads.
  @Binding var open: Bool
  @Binding var images: [ImageAttachment]
  /// Whether the transcript shows its latest message, and how to get back to it.
  var atLatest = true
  var toLatest: () -> Void = {}
  let onBtw: (String) -> Void
  @State private var shell = false
  @State private var attaching = false
  @State private var chosen: AttachmentSheet.Choice?
  @State private var picked: [PhotosPickerItem] = []
  @State private var choosingPhotos = false
  @State private var choosingFiles = false
  @State private var takingPhoto = false
  @State private var files: [UploadedFile] = []
  @State private var linking = false
  @State private var mentions = MentionSearch()
  @State private var dictation = Dictation()

  var body: some View {
    VStack(spacing: 8) {
      if open || !text.isEmpty || !images.isEmpty || !files.isEmpty {
        above
        card
      } else {
        if let offer = model.suggestedReplies, model.answering != offer.id {
          ReplyChips(offer: offer) { model.answer($0, to: offer.id) }
            .id(offer.id)
            .transition(.opacity)
        }

        HStack(spacing: 10) {
          dock

          if !atLatest {
            Button(action: toLatest) {
              Image(systemName: "arrow.down").font(.system(size: 17, weight: .medium)).frame(width: 48, height: 48)
            }
            .foregroundStyle(Palette.text)
            .glassEffect(Palette.glass.interactive(), in: .circle)
            .accessibilityLabel("Latest message")
            .transition(.scale.combined(with: .opacity))
          }
        }
      }
    }
    .padding(.horizontal, 12)
    .padding(.bottom, 6)
    .animation(.snappy, value: open)
    .animation(.snappy, value: atLatest)
    // The picker opens once this sheet has gone, since one sheet can't open over another.
    .sheet(isPresented: $attaching, onDismiss: openChosen) {
      AttachmentSheet { choice in
        chosen = choice
        attaching = false
      }
    }
    .fullScreenCover(isPresented: $takingPhoto) {
      CameraPicker { image in
        if let attachment = ImageAttachments.attachment(image) {
          images.append(attachment)
          compose()
        }
      }
      .ignoresSafeArea()
    }
    .photosPicker(
      isPresented: $choosingPhotos, selection: $picked, maxSelectionCount: AttachmentLimits.server.images,
      matching: .images
    )
    .onChange(of: picked) { _, items in
      Task {
        images += await ImageAttachments.load(items)
        if !images.isEmpty { compose() }
      }
    }
    .onChange(of: focused.wrappedValue) { _, isFocused in
      if !isFocused && text.isEmpty && images.isEmpty && files.isEmpty && !dictation.listening {
        open = false
        shell = false
      }
    }
    .onChange(of: text) { before, typed in
      if !typed.isEmpty { open = true }

      if !shell, before.isEmpty, typed.hasPrefix("!") {
        shell = true
        text = String(typed.dropFirst())
      }
    }
    .sheet(isPresented: $linking) { ChatLinkPicker().environment(model) }
    .fileImporter(isPresented: $choosingFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
      guard case .success(let urls) = result else { return }

      Task {
        files += await Uploads.send(urls, client: model.client, app: app)
        if !files.isEmpty { compose() }
      }
    }
    .task(id: MentionSearch.query(in: text)) {
      if let query = MentionSearch.query(in: text) {
        await mentions.search(query, app: app, client: model.client, ticket: model.ticket)
      }
    }
  }

  private var dock: some View {
    ComposerInput(placeholder: placeholder) {
      compose()
    } dictate: {
      compose()
      dictation.toggle(into: $text)
    }
  }

  @ViewBuilder
  private var above: some View {
    let commands = SlashCommands.all(for: model, app: app, btw: onBtw)

    if let matches = SlashCommands.matching(text, in: commands), !matches.isEmpty, !shell {
      SlashPanel(commands: matches) { command in
        if command.argument == nil {
          command.run("")
          text = ""
        } else {
          text = "/\(command.name) "
        }
      }
    } else if let query = MentionSearch.query(in: text), !shell {
      MentionPanel(search: mentions) { token in
        text = MentionSearch.replacing(query: query, in: text, with: token)
      }
    }

    if !files.isEmpty {
      ComposerChips {
        ForEach(files) { file in
          Button {
            files.removeAll { $0.id == file.id }
          } label: {
            ChipLabel(file.name, systemImage: "xmark", active: true)
          }
        }
      }
    }

  }

  private var card: some View {
    let canSend = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty || !files.isEmpty

    return ComposerCard(
      text: $text, focused: focused, placeholder: placeholder, mode: shell ? .shell : .message, dictation: dictation,
      canSend: canSend, working: model.working, attach: { attaching = true }, tray: tray,
      chips: shell || model.agent != nil ? chips : nil, send: submit, stop: model.stopTurn)
  }

  private var tray: AttachmentTray? {
    guard !images.isEmpty else { return nil }

    return AttachmentTray(
      items: images.enumerated().map { AttachmentThumb(id: "image-\($0.offset)", picture: .encoded($0.element)) },
      remove: { images.remove(at: $0) })
  }

  @ViewBuilder private var chips: some View {
    if shell {
      Button {
        shell = false
        focused.wrappedValue = true
      } label: {
        ChipLabel("shell", systemImage: "xmark", mono: true, active: true)
      }
      .accessibilityLabel("Back to a message")
    } else if let agent = model.agent {
      StatusChips(agent: agent)
    }
  }

  private func openChosen() {
    switch chosen {
    case .camera: takingPhoto = true
    case .photos: choosingPhotos = true
    case .file: choosingFiles = true
    case .link: linking = true
    case nil: break
    }

    chosen = nil
  }

  private func compose() {
    open = true
    focused.wrappedValue = true
  }

  private var placeholder: String {
    if shell { return "Run a command in this folder" }

    guard let ticket = model.ticket else { return "Message" }

    if ticket.isChat { return model.working ? "Reply to steer Visor" : "Reply to Visor" }

    return model.working ? "Reply to steer \(ticket.stageName)" : "Reply about \(ticket.stageName)"
  }

  private func submit() {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if dictation.listening { dictation.toggle(into: $text) }

    if shell {
      model.runShell(trimmed)
      text = ""

      return
    }

    let commands = SlashCommands.all(for: model, app: app, btw: onBtw)

    if SlashCommands.run(trimmed, in: commands) {
      text = ""

      return
    }

    model.send(trimmed, images: images, files: files)
    text = ""
    images = []
    files = []
    picked = []
  }
}
