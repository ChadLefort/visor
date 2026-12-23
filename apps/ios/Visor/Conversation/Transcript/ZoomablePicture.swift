import ImageIO
import SwiftUI
import VisorKit

struct ZoomablePicture: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let picture: Picture
  let loaded: (PlatformImage) -> Void
  @State private var image = Resource<PlatformImage>()

  private var client: VisorClient? { mediaClient.client(or: app.client) }

  var body: some View {
    Group {
      if let image = image.value {
        ZoomingImage(image: image)
      } else if let preview = MediaStore.shared.preview(picture, client) {
        Image(platform: preview).resizable().aspectRatio(contentMode: .fit)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else if image.problem != nil {
        Label("Picture unavailable", systemImage: "photo.badge.exclamationmark").foregroundStyle(Palette.muted)
      } else {
        MascotLoading()
      }
    }
    .task(id: "\(client?.server.origin.absoluteString ?? ""):\(picture.id)") {
      await image.load(picture, client, box: nil)

      if let loaded = image.value { self.loaded(loaded) }
    }
  }
}
