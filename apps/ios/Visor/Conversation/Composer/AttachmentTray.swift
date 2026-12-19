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

struct AttachmentTray: View {
  static let size: CGFloat = 72

  let items: [AttachmentThumb]
  let remove: (Int) -> Void
  var markUp: ((Int, ImageAttachment) -> Void)?
  var comment: AttachedComment?
  var onDismiss: (() -> Void)?
  @State private var marking: Marking?

  private struct Marking: Identifiable {
    let index: Int
    let image: ImageAttachment

    var id: Int { index }
  }

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        if let comment { comment }

        ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
          Thumbnail(item: item, open: opener(index, item)) { remove(index) }
        }
      }
    }
    .padding(.top, 2)
    .coversScreen(item: $marking, onDismiss: onDismiss) { marking in
      ImageMarkupView(attachment: marking.image) { markUp?(marking.index, $0) }
    }
  }

  private func opener(_ index: Int, _ item: AttachmentThumb) -> (() -> Void)? {
    guard markUp != nil, !item.uploading, case .encoded(let image) = item.picture else { return nil }

    return { marking = Marking(index: index, image: image) }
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
            .clipShape(.rect(cornerRadius: 14))
          }
        }
        .overlay(alignment: .topTrailing) {
          if !item.uploading {
            Button(action: remove) {
              Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                .frame(width: 20, height: 20).background(.black.opacity(0.6), in: .circle)
                .overlay { Circle().stroke(.white.opacity(0.3), lineWidth: 1) }
                .frame(width: 32, height: 32).contentShape(.rect)
            }
            .accessibilityLabel(item.duration == nil ? "Remove photo" : "Remove video")
          }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(item.duration == nil ? "attached-photo" : "attached-video")
    }

    @ViewBuilder private var opening: some View {
      let framed =
        picture
        .frame(width: AttachmentTray.size, height: AttachmentTray.size)
        .clipShape(.rect(cornerRadius: 14))
        .contentShape(.rect(cornerRadius: 14))

      if let open {
        Button(action: open) { framed }.buttonStyle(.plain).accessibilityLabel("Mark up photo")
      } else {
        framed
      }
    }

    @ViewBuilder private var picture: some View {
      switch item.picture {
      case .encoded(let image):
        if let data = image.bytes, let ui = PlatformImage(data: data) {
          Image(platform: ui).resizable().scaledToFill()
        } else {
          Palette.panelLight
        }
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
    HStack(alignment: .top, spacing: 6) {
      Image(systemName: "text.bubble").font(ChatFont.caption).foregroundStyle(Palette.dim)
      Text(text).font(ChatFont.caption).foregroundStyle(Palette.muted).lineLimit(3)
    }
    .padding(.leading, 10)
    .padding(.trailing, 22)
    .padding(.vertical, 9)
    .frame(width: 168, height: AttachmentTray.size, alignment: .topLeading)
    .background(Palette.panelLight, in: .rect(cornerRadius: 14))
    .overlay(alignment: .topTrailing) {
      Button(action: remove) {
        Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundStyle(Palette.muted)
          .frame(width: 28, height: 28).contentShape(.rect)
      }
      .accessibilityLabel("Remove comment")
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("attached-comment")
  }
}
