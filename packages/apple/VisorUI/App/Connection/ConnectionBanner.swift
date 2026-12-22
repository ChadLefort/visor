import SwiftUI
import VisorKit

struct ConnectionBanner: View {
  @Environment(AppModel.self) private var app
  let trouble: StreamTrouble?
  let retry: () -> Void
  @State private var taps = 0

  var body: some View {
    if let trouble {
      HStack(spacing: 12) {
        Image(systemName: app.connectivity.offline ? "wifi.slash" : "exclamationmark.triangle.fill")
          .foregroundStyle(Palette.yellow)

        VStack(alignment: .leading, spacing: 2) {
          Text(app.connectivity.offline ? VisorError.offline.message : trouble.problem.message)
            .font(.subheadline.weight(.medium))
            .foregroundStyle(Palette.text)

          TimelineView(.periodic(from: .now, by: 1)) { context in
            Text(Self.detail(trouble, at: context.date))
              .font(.footnote)
              .foregroundStyle(Palette.muted)
              .monospacedDigit()
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        // Always tappable: mid-try, as right after turning a VPN on, it drops the stalled try for a fresh one.
        Button("Try now") {
          taps += 1
          retry()
        }
        .font(.subheadline.weight(.medium))
        .glassButton()
        .sensoryFeedback(.impact(weight: .light), trigger: taps)
      }
      .padding(14)
      .controlGlass(in: .rect(cornerRadius: 22), tint: Palette.yellow.opacity(0.16), interactive: false)
      .padding(.horizontal, 12)
      .padding(.top, 4)
      .transition(.move(edge: .top).combined(with: .opacity))
    }
  }

  static func detail(_ trouble: StreamTrouble, at now: Date) -> String {
    let wait = trouble.retry.map { Int($0.timeIntervalSince(now).rounded(.up)) } ?? 0
    let trying = wait > 0 ? "Trying again in \(wait) s" : "Trying again now"

    guard let heard = trouble.heard, now.timeIntervalSince(heard) >= 60 else { return trying }

    return "\(trying). Updated \(age.localizedString(for: heard, relativeTo: now))"
  }

  private static let age: RelativeDateTimeFormatter = {
    let formatter = RelativeDateTimeFormatter()

    formatter.unitsStyle = .full

    return formatter
  }()
}
