import SwiftUI
import VisorKit

struct InlineArtifact: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(TranscriptRowState.self) private var rows
  @Environment(\.openArtifact) private var openArtifact
  let saved: SavedArtifact

  var body: some View {
    let page = model.client?.address(VisorClient.inlineArtifactPath(model.key, saved.id, version: saved.version))
      .map(rows.inlinePages.page)

    if let artifact = saved.summary(in: model.artifacts), let page, let client = model.client {
      InlineArtifactCard(title: saved.title, page: page, client: client) {
        app.dropFieldFocus()
        openArtifact?.open(saved.id, saved.version == artifact.versions.first ? nil : saved.version)
      }
    } else {
      ArtifactCard(saved: saved).onAppear { page?.close() }
    }
  }
}

private struct InlineArtifactCard: View {
  @Environment(TranscriptRowState.self) private var rows
  let title: String
  let page: InlineArtifactPage
  let client: VisorClient
  let open: () -> Void

  var body: some View {
    VStack(spacing: 0) {
      if let problem = page.load.problem {
        ArtifactProblem(problem: problem) { page.close() }
      } else {
        InlineArtifactFrame(page: page, pages: rows.inlinePages, client: client)
          .id(ObjectIdentifier(page.load))
          .frame(height: page.shownHeight)
          .opacity(page.load.shown ? 1 : 0)
          .overlay { if !page.load.shown { LoadingRing() } }
          .overlay(alignment: .bottom) { if page.tall { fade } }
      }

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      footer
    }
    .background(Palette.panel)
    .clipShape(.rect(cornerRadius: 14))
    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.borderSubtle))
  }

  private var fade: some View {
    LinearGradient(colors: [Palette.panel.opacity(0), Palette.panel], startPoint: .top, endPoint: .bottom)
      .frame(height: 24)
      .allowsHitTesting(false)
  }

  private var footer: some View {
    HStack(spacing: 12) {
      Text(title).foregroundStyle(Palette.muted).lineLimit(1)

      Spacer(minLength: 0)

      Button(action: open) {
        Label(page.cut ? "See the rest" : "Open", systemImage: "arrow.up.left.and.arrow.down.right")
          .fontWeight(.medium)
          .foregroundStyle(Palette.text)
          .padding(.vertical, 12)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .fixedSize()
      .accessibilityLabel(page.cut ? "See the rest of \(title)" : "Open \(title)")
    }
    .font(ChatFont.footnote)
    .padding(.horizontal, 14)
  }
}
