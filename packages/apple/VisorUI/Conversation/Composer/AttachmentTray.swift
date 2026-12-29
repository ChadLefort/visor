import SwiftUI
import VisorKit

struct AttachmentThumb: Identifiable {
  enum Picture {
    case encoded(ImageAttachment)
    case decoded(PlatformImage)
  }

  let id: String
  let picture: Picture?
  var duration: Double?
  var uploading = false
}

struct AttachedPick: Identifiable {
  let id: UUID
  let label: String
  let detail: String?
  let isElement: Bool
  let tag: String?
  let snippet: String?
  let image: ImageAttachment
  let marked: Bool
  let markUp: (ImageAttachment) -> Void
  let remove: () -> Void
}

struct AttachmentTray: View {
  static let size: CGFloat = 72
  static let widest: CGFloat = 168
  static let radius: CGFloat = 14

  let items: [AttachmentThumb]
  let remove: (Int) -> Void
  var markUp: ((Int, ImageAttachment) -> Void)?
  var comment: AttachedComment?
  var files: [UploadedFile] = []
  var removeFile: ((UploadedFile) -> Void)?
  var picks: [AttachedPick] = []
  var snippets: [CodeSnippet] = []
  var removeSnippet: ((CodeSnippet) -> Void)?
  var onDismiss: (() -> Void)?
  @State private var marking: Marking?

  private struct Marking: Identifiable {
    let id: String
    let image: ImageAttachment
    let save: (ImageAttachment) -> Void
  }

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        if let comment { comment }

        ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
          Thumbnail(item: item, open: opener(index, item)) { remove(index) }
        }

        ForEach(files) { file in
          AttachedFileClip(file: file) { removeFile?(file) }
        }

        ForEach(snippets) { snippet in
          AttachedSnippetClip(snippet: snippet) { removeSnippet?(snippet) }
        }

        ForEach(picks) { pick in
          AttachedPickClip(pick: pick) {
            marking = Marking(id: pick.id.uuidString, image: pick.image, save: pick.markUp)
          }
        }
      }
    }
    .scrollEdgeFades(.horizontal)
    .padding(.top, 2)
    .coversScreen(item: $marking, onDismiss: onDismiss) { marking in
      ImageMarkupView(attachment: marking.image, done: marking.save)
    }
  }

  private func opener(_ index: Int, _ item: AttachmentThumb) -> (() -> Void)? {
    guard markUp != nil, !item.uploading, case .encoded(let image) = item.picture else { return nil }

    return { marking = Marking(id: item.id, image: image) { markUp?(index, $0) } }
  }

  private struct Thumbnail: View {
    let item: AttachmentThumb
    let open: (() -> Void)?
    let remove: () -> Void

    var body: some View {
      opening
        .overlay {
          if let duration = item.duration { videoMarks(duration) }
        }
        .overlay {
          if item.uploading {
            LoadingRing(tint: .white).frame(maxWidth: .infinity, maxHeight: .infinity).background(
              .black.opacity(0.45)
            )
            .clipShape(.rect(cornerRadius: AttachmentTray.radius))
          }
        }
        .overlay(alignment: .topTrailing) {
          if !item.uploading {
            PictureRemoveButton(label: item.duration == nil ? "Remove photo" : "Remove video", action: remove)
          }
        }
        .clipActions(markUp: open, remove: remove)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(item.duration == nil ? "attached-photo" : "attached-video")
    }

    @ViewBuilder private var opening: some View {
      let framed =
        picture
        .frame(width: AttachmentTray.size, height: AttachmentTray.size)
        .clipShape(.rect(cornerRadius: AttachmentTray.radius))
        .contentShape(.rect(cornerRadius: AttachmentTray.radius))

      if let open {
        Button(action: open) { framed }.buttonStyle(.plain).accessibilityLabel("Mark up photo")
      } else {
        framed
      }
    }

    @ViewBuilder private var picture: some View {
      switch item.picture {
      case .encoded(let image):
        PictureView(
          picture: .attached(image), box: CGSize(width: AttachmentTray.size, height: AttachmentTray.size), fill: true)
      case .decoded(let ui): Image(platform: ui).resizable().scaledToFill()
      case nil: Palette.panelLight.overlay { Image(systemName: "film").foregroundStyle(Palette.muted) }
      }
    }

    private func videoMarks(_ duration: Double) -> some View {
      ZStack(alignment: .bottomLeading) {
        Image(systemName: "play.fill").font(.system(size: 12)).foregroundStyle(.white)
          .frame(width: 28, height: 28).background(.black.opacity(0.5), in: .circle)
          .frame(maxWidth: .infinity, maxHeight: .infinity)

        Text(MediaKind.clock(duration)).font(ChatFont.caption2.monospacedDigit().weight(.medium)).foregroundStyle(
          .white
        )
        .padding(.horizontal, 5).padding(.vertical, 1).background(.black.opacity(0.55), in: .capsule).padding(5)
      }
    }
  }
}

struct AttachedComment: View {
  let text: String
  let remove: () -> Void

  var body: some View {
    ClipTile(label: "Remove comment", remove: remove) {
      Image(systemName: "text.bubble").font(ChatFont.caption).foregroundStyle(Palette.dim)
    } lines: {
      Text(text).font(ChatFont.caption).foregroundStyle(Palette.muted).lineLimit(3)
    }
    .accessibilityIdentifier("attached-comment")
  }
}

private struct ClipTile<Icon: View, Lines: View>: View {
  let label: String
  var markUp: (() -> Void)?
  let remove: () -> Void
  @ViewBuilder let icon: () -> Icon
  @ViewBuilder let lines: () -> Lines

  var body: some View {
    HStack(alignment: .top, spacing: 6) {
      icon()
      VStack(alignment: .leading, spacing: 2) { lines() }
    }
    .padding(.leading, 10)
    .padding(.trailing, 22)
    .padding(.vertical, 9)
    .frame(width: AttachmentTray.widest, height: AttachmentTray.size, alignment: .topLeading)
    .background(Palette.panelLight, in: .rect(cornerRadius: AttachmentTray.radius))
    .contentShape(.rect(cornerRadius: AttachmentTray.radius))
    .overlay(alignment: .topTrailing) {
      Button(action: remove) {
        Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundStyle(Palette.muted)
          .frame(width: 28, height: 28).contentShape(.rect)
      }
      .buttonStyle(.plain)
      .hint(label)
    }
    .clipActions(markUp: markUp, remove: remove)
    .accessibilityElement(children: .contain)
  }
}

private struct PictureRemoveButton: View {
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
        .frame(width: 20, height: 20).background(.black.opacity(0.6), in: .circle)
        .overlay { Circle().stroke(.white.opacity(0.3), lineWidth: 1) }
        .frame(width: 32, height: 32).contentShape(.rect)
    }
    .buttonStyle(.plain)
    .hint(label)
  }
}

private struct AttachedFileClip: View {
  let file: UploadedFile
  let remove: () -> Void
  #if os(macOS)
    @Environment(AppModel.self) private var app
  #endif

  var body: some View {
    ClipTile(label: "Remove \(file.name)", remove: remove) {
      FileTypeIcon(path: file.name, size: 14)
    } lines: {
      Text(file.name).font(ChatFont.caption).foregroundStyle(Palette.text).lineLimit(2).truncationMode(.middle)
      Text(UploadedFile.formatSize(file.size)).font(ChatFont.caption2.monospacedDigit()).foregroundStyle(Palette.dim)
    }
    .accessibilityIdentifier("attached-file")
    #if os(macOS)
      .keyboardFocusable()
      .onKeyPress(.space) {
        guard let client = app.client else { return .ignored }

        QuickLookPreview.shared.toggleUploaded(file, client: client, app: app)

        return .handled
      }
      .contextMenu {
        Button("Quick Look", systemImage: "eye") {
          if let client = app.client {
            QuickLookPreview.shared.toggleUploaded(file, client: client, app: app)
          }
        }
        Button("Remove", systemImage: "trash", role: .destructive, action: remove)
      }
    #endif
  }
}

private struct AttachedSnippetClip: View {
  let snippet: CodeSnippet
  let remove: () -> Void

  var body: some View {
    ClipTile(label: "Remove \(snippet.label)", remove: remove) {
      Image(systemName: "text.alignleft").font(ChatFont.caption).foregroundStyle(Palette.dim)
    } lines: {
      Text(snippet.label).font(.mono(11.5, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
        .truncationMode(.head)
      Text(snippet.text).font(ChatFont.caption).foregroundStyle(Palette.muted).lineLimit(2)
    }
    .accessibilityIdentifier("attached-snippet")
  }
}

private struct AttachedPickClip: View {
  let pick: AttachedPick
  let open: () -> Void

  private var identifier: String { pick.isElement ? "attached-element-pick" : "attached-browser-pick" }

  private var name: String { pick.isElement ? "<\(pick.tag ?? "el")>" : pick.label }

  var body: some View {
    if pick.image.data != nil {
      Button(action: open) {
        PictureView(
          picture: .attached(pick.image), box: CGSize(width: AttachmentTray.widest, height: AttachmentTray.size),
          radius: 0
        )
        .frame(minWidth: AttachmentTray.size * 1.5, minHeight: AttachmentTray.size)
        .background(Palette.panelLight)
        .clipShape(.rect(cornerRadius: AttachmentTray.radius))
        .contentShape(.rect(cornerRadius: AttachmentTray.radius))
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Mark up \(pick.label)")
      .overlay(alignment: .bottomLeading) { badge }
      .overlay(alignment: .topTrailing) { PictureRemoveButton(label: "Remove \(pick.label)", action: pick.remove) }
      .clipActions(markUp: open, remove: pick.remove)
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier(identifier)
    } else {
      ClipTile(label: "Remove \(pick.label)", markUp: open, remove: pick.remove) {
        Image(systemName: pick.isElement ? "chevron.left.forwardslash.chevron.right" : "safari")
          .font(ChatFont.caption).foregroundStyle(Palette.dim)
      } lines: {
        Text(name).font(.mono(11.5, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
        if let detail = pick.snippet ?? pick.detail {
          Text(detail).font(ChatFont.caption).foregroundStyle(Palette.muted).lineLimit(2)
        }
      }
      .accessibilityIdentifier(identifier)
    }
  }

  private var badge: some View {
    HStack(spacing: 4) {
      if pick.marked {
        Image(systemName: "pencil.tip").font(.system(size: 9, weight: .semibold)).accessibilityLabel("Marked up")
      }

      Text(name).font(.mono(10, weight: .medium)).lineLimit(1)
    }
    .foregroundStyle(.white)
    .padding(.horizontal, 5).padding(.vertical, 1).background(.black.opacity(0.55), in: .capsule).padding(5)
  }
}
