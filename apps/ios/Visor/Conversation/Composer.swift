import PhotosUI
import SwiftUI
import VisorKit

/// The conversation's composer. At rest it's a slim dock: attach, shell, dictate and write, with a
/// circle beside it back to the latest message once the transcript is scrolled up. Writing opens a
/// card: the field on top, attach and shell mode at its bottom left, the mic and Send at its right,
/// with the model and rings as chips above it, and `/` commands and `@` mentions above those. It
/// folds back once the field is empty and put away.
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
        if !model.suggestedReplies.isEmpty {
          SuggestedReplies(replies: model.suggestedReplies) { model.send($0) }
            .frame(maxWidth: .infinity, alignment: .leading)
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
    .sheet(isPresented: $attaching) {
      AttachmentSheet { choice in
        attaching = false

        // The next picker waits for this sheet to go, since one sheet can't open over another.
        Task {
          try? await Task.sleep(for: .milliseconds(450))

          switch choice {
          case .camera: takingPhoto = true
          case .photos: choosingPhotos = true
          case .file: choosingFiles = true
          case .link: linking = true
          }
        }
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
    .photosPicker(isPresented: $choosingPhotos, selection: $picked, maxSelectionCount: 6, matching: .images)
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
    .onChange(of: text) { _, typed in
      if !typed.isEmpty { open = true }
    }
    .linkPrompt(isPresented: $linking) { model.link($0) }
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
      MentionPanel(search: mentions, query: query) { token in
        text = MentionSearch.replacing(query: query, in: text, with: token)
      }
    }

    if !images.isEmpty { AttachedImages(images: $images) }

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

    if !shell, let agent = model.agent { StatusChips(agent: agent) }
  }

  private var card: some View {
    let canSend = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty || !files.isEmpty

    return ComposerCard(
      text: $text, focused: focused, placeholder: placeholder, mono: shell, dictation: dictation, canSend: canSend,
      working: model.working, shellOn: shell, attach: { attaching = true },
      shell: {
        shell.toggle()
        focused.wrappedValue = true
      }, send: submit, stop: model.stopTurn)
  }

  private func compose(_ start: String = "") {
    if !start.isEmpty && text.isEmpty { text = start }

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

/// The resting composer every screen shares: a slim glass field with the mic, which opens into the
/// card when touched, and beside it Ask Visor, which brings up Sentinel to talk.
struct ComposerInput: View {
  @Environment(AppModel.self) private var app
  let placeholder: String
  let write: () -> Void
  let dictate: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      field

      Button {
        app.sentinelOpen = true
      } label: {
        ComposerGlyph(symbol: "waveform").frame(width: 48, height: 48).contentShape(.circle)
      }
      .foregroundStyle(Palette.accent)
      .glassEffect(Palette.glass.interactive(), in: .circle)
      .accessibilityLabel("Ask Visor")
    }
  }

  private var field: some View {
    HStack(spacing: 4) {
      Button(action: write) {
        Text(placeholder)
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
          .padding(.leading, 18)
          .contentShape(.rect)
      }
      .accessibilityLabel("Write a message")
      .accessibilityIdentifier("composer-field")

      Button(action: dictate) {
        ComposerGlyph(symbol: "mic").frame(width: 46, height: 48).contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .accessibilityLabel("Dictate")
    }
    .padding(.trailing, 4)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }
}

/// The open card every composer shares: the field over attach and shell on the left, and the mic
/// with Send, or Stop while Visor works and there's nothing to send, on the right.
struct ComposerCard: View {
  @Binding var text: String
  var focused: FocusState<Bool>.Binding
  let placeholder: String
  var mono = false
  let dictation: Dictation
  let canSend: Bool
  var working = false
  var shellOn = false
  let attach: () -> Void
  var shell: (() -> Void)?
  let send: () -> Void
  var stop: () -> Void = {}

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      TextField(placeholder, text: $text, prompt: Text(placeholder).foregroundStyle(Palette.dim), axis: .vertical)
        .lineLimit(1...6)
        .font(mono ? .mono(16) : .body)
        .focused(focused)
        .padding(.horizontal, 6)
        .padding(.top, 8)

      HStack(spacing: 2) {
        icon("plus", "Add attachment", tint: Palette.text, attach)

        if let shell {
          icon(
            ComposerGlyph.shell, shellOn ? "Back to a message" : "Run a shell command",
            tint: shellOn ? Palette.accent : Palette.text, shell)
        }

        Spacer(minLength: 8)

        icon(
          dictation.listening ? "mic.fill" : "mic", dictation.listening ? "Stop dictating" : "Dictate",
          tint: dictation.listening ? Palette.accent : Palette.text
        ) { dictation.toggle(into: $text) }

        if working && !canSend {
          Button("Stop", systemImage: "stop.fill", action: stop)
            .labelStyle(.iconOnly)
            .font(.footnote.weight(.bold))
            .foregroundStyle(Palette.bg)
            .frame(width: 40, height: 40)
            .background(Palette.text, in: .circle)
        } else {
          SendButton(enabled: canSend, action: send)
        }
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 8)
    .composerSurface()
  }

  private func icon(_ symbol: String, _ label: String, tint: Color, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      ComposerGlyph(symbol: symbol).frame(width: 42, height: 40).contentShape(.rect)
    }
    .foregroundStyle(tint)
    .accessibilityLabel(label)
  }
}

/// A composer button's icon: an SF Symbol, or for shell mode a bare prompt, as the desktop app draws it.
struct ComposerGlyph: View {
  static let shell = ">_"

  let symbol: String

  var body: some View {
    if symbol == Self.shell {
      Text(Self.shell).font(.mono(17, weight: .semibold)).tracking(-1)
    } else {
      Image(systemName: symbol).font(.system(size: 19, weight: .regular))
    }
  }
}

/// What + adds to a message: a new photo, photos from the library, a file, or a link.
struct AttachmentSheet: View {
  enum Choice { case camera, photos, file, link }

  let choose: (Choice) -> Void

  var body: some View {
    NavigationStack {
      List {
        Section {
          if UIImagePickerController.isSourceTypeAvailable(.camera) {
            option("Camera", detail: "Take a new photo", systemImage: "camera") { choose(.camera) }
          }

          option("Photo", detail: "Choose from your library", systemImage: "photo.on.rectangle") { choose(.photos) }
          option("File", detail: "Upload a file to Visor", systemImage: "doc") { choose(.file) }
        }

        Section {
          option("Link", detail: "A ticket or pull request", systemImage: "link") { choose(.link) }
        }
      }
      .navigationTitle("Add attachment")
      .navigationBarTitleDisplayMode(.inline)
    }
    .presentationDetents([.medium])
    .presentationDragIndicator(.visible)
  }

  private func option(_ title: String, detail: String, systemImage: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Label {
        VStack(alignment: .leading, spacing: 2) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(.subheadline).foregroundStyle(Palette.muted)
        }
      } icon: {
        Image(systemName: systemImage).foregroundStyle(Palette.accent)
      }
    }
  }
}

/// Send: the accent's native prominent glass while there's something to send.
struct SendButton: View {
  let enabled: Bool
  let action: () -> Void
  @State private var sent = 0

  var body: some View {
    Button {
      sent += 1
      action()
    } label: {
      Image(systemName: "arrow.up").font(.body.weight(.semibold)).frame(width: 22, height: 26)
    }
    .buttonStyle(.glassProminent)
    .buttonBorderShape(.circle)
    .tint(enabled ? Palette.accent : Palette.panelLight)
    .foregroundStyle(enabled ? Palette.onAccent : Palette.dim)
    .disabled(!enabled)
    .sensoryFeedback(.impact(weight: .light), trigger: sent)
    .accessibilityLabel("Send")
  }
}

/// The camera, for a photo taken now.
struct CameraPicker: UIViewControllerRepresentable {
  let taken: (UIImage) -> Void
  @Environment(\.dismiss) private var dismiss

  func makeUIViewController(context: Context) -> UIImagePickerController {
    let picker = UIImagePickerController()

    picker.sourceType = .camera
    picker.delegate = context.coordinator

    return picker
  }

  func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    let parent: CameraPicker

    init(_ parent: CameraPicker) {
      self.parent = parent
    }

    func imagePickerController(
      _ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
      if let image = info[.originalImage] as? UIImage { parent.taken(image) }

      parent.dismiss()
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
      parent.dismiss()
    }
  }
}

/// The thin row of chips above the composer: model, thinking and, for a new chat, its folder.
struct ComposerChips<Content: View>: View {
  @ViewBuilder let content: () -> Content

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) { content() }.padding(.horizontal, 2)
    }
  }
}

struct ChipLabel: View {
  let title: String
  let systemImage: String?
  var mono = false
  var active = false

  init(_ title: String, systemImage: String? = nil, mono: Bool = false, active: Bool = false) {
    self.title = title
    self.systemImage = systemImage
    self.mono = mono
    self.active = active
  }

  var body: some View {
    HStack(spacing: 5) {
      if let systemImage { Image(systemName: systemImage).font(.caption) }
      Text(title).font(mono ? .mono(12) : .caption.weight(.medium)).lineLimit(1)
    }
    .foregroundStyle(active ? Palette.accent : Palette.muted)
    .padding(.horizontal, 10)
    .frame(minHeight: 30)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
    .contentShape(.capsule)
  }
}

extension View {
  /// Asks for a Jira key or a pull request's address to link.
  func linkPrompt(isPresented: Binding<Bool>, link: @escaping (ItemLinks) -> Void) -> some View {
    modifier(LinkPrompt(isPresented: isPresented, link: link))
  }
}

private struct LinkPrompt: ViewModifier {
  @Binding var isPresented: Bool
  let link: (ItemLinks) -> Void
  @State private var typed = ""

  func body(content: Content) -> some View {
    content.alert("Link a ticket or pull request", isPresented: $isPresented) {
      TextField("TEST-428 or a pull request link", text: $typed)
        .textInputAutocapitalization(.characters)
      Button("Link") {
        if let links = ItemLinks(typed) { link(links) }
        typed = ""
      }
      Button("Cancel", role: .cancel) { typed = "" }
    }
  }
}

struct SlashPanel: View {
  let commands: [SlashCommand]
  let pick: (SlashCommand) -> Void

  var body: some View {
    ScrollView {
      VStack(spacing: 2) {
        ForEach(commands) { command in
          Button {
            pick(command)
          } label: {
            HStack(spacing: 14) {
              Text("/" + command.name + (command.argument == nil ? "" : " …"))
                .font(.mono(16))
                .foregroundStyle(command.id == commands.first?.id ? Palette.accent : Palette.text)
                .frame(width: 110, alignment: .leading)
              Text(command.description).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
              Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(command.id == commands.first?.id ? Palette.accentSoft : .clear, in: .rect(cornerRadius: 12))
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(6)
    }
    .frame(maxHeight: 300)
    .fixedSize(horizontal: false, vertical: true)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
  }
}

struct SuggestedReplies: View {
  let replies: [String]
  let pick: (String) -> Void

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(replies, id: \.self) { reply in
          Button(reply) { pick(reply) }
            .font(.subheadline.weight(.medium))
            .buttonStyle(.glass)
        }
      }
      .padding(.horizontal, 4)
    }
  }
}

struct AttachedImages: View {
  @Binding var images: [ImageAttachment]

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(Array(images.enumerated()), id: \.offset) { index, image in
          if let data = Data(base64Encoded: image.data), let ui = UIImage(data: data) {
            Image(uiImage: ui).resizable().scaledToFill().frame(width: 56, height: 56).clipShape(
              .rect(cornerRadius: 10)
            )
            .overlay(alignment: .topTrailing) {
              Button("Remove", systemImage: "xmark.circle.fill") { images.remove(at: index) }
                .labelStyle(.iconOnly).foregroundStyle(.white, .black.opacity(0.6))
            }
          }
        }
      }
    }
  }
}

/// Photos sent inline as base64, each kept as small as the server takes.
enum ImageAttachments {
  static func load(_ items: [PhotosPickerItem]) async -> [ImageAttachment] {
    var images: [ImageAttachment] = []

    for item in items.prefix(AttachmentLimits.server.images) {
      guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
        continue
      }

      if let attachment = attachment(image) { images.append(attachment) }
    }

    return images
  }

  /// A photo as a JPEG, its quality stepped down until its base64 fits what the server takes.
  static func attachment(_ image: UIImage) -> ImageAttachment? {
    let limit = AttachmentLimits.server.imageLength
    var quality = 0.85
    var data = image.jpegData(compressionQuality: quality)?.base64EncodedString()

    while let current = data, current.count > limit, quality > 0.2 {
      quality -= 0.15
      data = image.jpegData(compressionQuality: quality)?.base64EncodedString()
    }

    guard let data, data.count <= limit else { return nil }

    return ImageAttachment(mimeType: "image/jpeg", data: data)
  }
}

/// Files sent to the server for a message, each read from where the owner picked it.
enum Uploads {
  nonisolated struct Body: Encodable {
    let name: String
    let data: String
  }

  static func send(_ urls: [URL], client: VisorClient?, app: AppModel) async -> [UploadedFile] {
    guard let client else { return [] }

    var sent: [UploadedFile] = []

    for url in urls.prefix(AttachmentLimits.server.files) {
      let access = url.startAccessingSecurityScopedResource()

      defer { if access { url.stopAccessingSecurityScopedResource() } }

      guard let data = try? Data(contentsOf: url), data.count <= AttachmentLimits.server.fileBytes else {
        app.failure =
          "\(url.lastPathComponent) is over \(UploadedFile.formatSize(Double(AttachmentLimits.server.fileBytes)))."

        continue
      }

      do {
        sent.append(
          try await client.post("/api/uploads", Body(name: url.lastPathComponent, data: data.base64EncodedString())))
      } catch {
        app.failure = error.localizedDescription
      }
    }

    return sent
  }
}
