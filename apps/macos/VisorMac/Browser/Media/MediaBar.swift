import AppKit
import SwiftUI
import VisorKit

struct MediaBar: View {
  static let control = "browser-media"

  let tab: BrowserTab

  var body: some View {
    VStack(spacing: 0) {
      if let question = tab.media.question {
        MediaQuestionLine(tab: tab, question: question).id(question.request.id)
      }

      if let blocked = tab.media.blocked { MediaBlockedLine(media: tab.media, blocked: blocked) }
    }
    .onExitCommand { tab.media.notNow() }
    .vimControls(.browserBar)
  }
}

private struct MediaQuestionLine: View {
  // oxlint-disable-next-line visor/comments -- a page can time its question so that a click meant for it lands on Allow
  /// How long the line has to show before Allow counts, so a click or key meant for the page can't answer it.
  private static let settles: Duration = .milliseconds(500)

  let tab: BrowserTab
  let question: MediaQuestions.Question
  @State private var shown = ContinuousClock.now

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(question.line).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)

      Button("Don't allow") { answer(false) }
        .buttonStyle(BoardButtonStyle())
        .accessibilityIdentifier(MediaBar.control)

      Button("Allow") {
        if shown.duration(to: .now) >= Self.settles { answer(true) }
      }
      .buttonStyle(BoardButtonStyle())
      .accessibilityIdentifier(MediaBar.control)
    }
    .browserStatusLine()
    .accessibilityElement(children: .contain)
    .onAppear {
      shown = .now
      AccessibilityNotification.Announcement(question.line).post()
    }
  }

  private func answer(_ allowed: Bool) {
    let origin = question.request.origin

    tab.changeMedia(of: origin) { $0.remember(allowed, question.devices, for: origin) }
  }
}

private struct MediaBlockedLine: View {
  let media: BrowserMedia
  let blocked: BrowserMedia.Blocked

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(
        "macOS doesn't let Visor use your \(PageDevice.names(blocked.devices)), so \(blocked.site.name) can't either."
      )
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)

      if let settings = PageDevice.allCases.first(where: blocked.devices.contains)?.systemSettings {
        Button("Open System Settings") { NSWorkspace.shared.open(settings) }.buttonStyle(BoardButtonStyle())
      }

      Button("Dismiss", systemImage: "xmark") { media.dismissBlocked() }
        .labelStyle(.iconOnly)
        .buttonStyle(BoardButtonStyle())
        .hint("Dismiss")
    }
    .browserStatusLine()
    .accessibilityElement(children: .contain)
  }
}

struct MediaUseBadge: View {
  let media: BrowserMedia

  var body: some View {
    if !media.using.isEmpty {
      let label = "Using your \(PageDevice.names(media.using))"

      HStack(spacing: 2) {
        ForEach(PageDevice.allCases.filter(media.using.contains), id: \.self) { Image(systemName: $0.symbol) }
      }
      .font(.system(size: 10))
      .foregroundStyle(Palette.accent)
      .help(label)
      .accessibilityElement()
      .accessibilityLabel(label)
    }
  }
}

struct SiteMediaMenu: View {
  let tab: BrowserTab

  var body: some View {
    let answers = tab.media.memory.answers

    ForEach(sites.filter { !answers[$0].isEmpty }, id: \.self) { site in
      Section(site.name) {
        ForEach(PageDevice.allCases.filter { answers[site][$0] != nil }, id: \.self) { device in
          Toggle(
            device.name, systemImage: device.symbol,
            isOn: Binding {
              answers[site][device] == true
            } set: { allowed in
              tab.changeMedia(of: site) { $0.remember(allowed, [device], for: site) }
            })
        }

        Button("Ask again next time", systemImage: "arrow.counterclockwise") {
          tab.changeMedia(of: site) { $0.forget(site) }
        }
      }
    }
  }

  private var sites: [PageOrigin] {
    let page = tab.address.flatMap { PageOrigin($0.absoluteString) }

    return (page.map { [$0] } ?? []) + tab.media.askers.filter { $0 != page }
  }
}
