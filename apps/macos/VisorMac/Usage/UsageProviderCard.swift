import SwiftUI
import VisorKit

struct UsageProviderCard: View {
  enum Foot {
    case none, bones, chart
  }

  let card: UsageCard
  let days: Int
  let foot: Foot
  let open: () -> Void

  var body: some View {
    Button(action: open) {
      VStack(alignment: .leading, spacing: 0) {
        VStack(alignment: .leading, spacing: Space.md) {
          head

          if let usage = card.usage { UsageLimitRows(usage: usage) }
        }
        .padding(.horizontal, Space.lg)
        .padding(.top, 18)
        .padding(.bottom, Space.md)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)

        switch foot {
        case .none: EmptyView()
        case .bones: UsageFootBones().ghost()
        case .chart: if let spend = card.spend { chart(spend) }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .boardCard()
      .contentShape(.rect(cornerRadius: CardLook.radius))
    }
    .buttonStyle(UsageCardStyle())
    .accessibilityLabel("\(card.label) details")
  }

  private var head: some View {
    HStack(spacing: Space.sm) {
      UsageProviderTile(provider: card.provider, size: 28)

      VStack(alignment: .leading, spacing: 1) {
        Text(card.label).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)

        if let name = card.usage?.account?.accountName {
          Text(name).font(.system(size: 14)).foregroundStyle(Palette.dim).lineLimit(1)
        }
      }

      Spacer(minLength: Space.sm)

      HStack(spacing: 2) {
        Text("Details")
        Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
      }
      .font(.system(size: 14, weight: .medium))
      .foregroundStyle(Palette.muted)
    }
  }

  private func chart(_ spend: UsageHistory.Provider) -> some View {
    HStack(spacing: Space.lg) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(UsageLabels.cost(spend.spend.cost)).font(.mono(18, weight: .bold)).foregroundStyle(Palette.text)
        Text("\(UsageLabels.tokens(spend.spend.tokens.total)) tokens · \(days) days")
          .font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
      }
      .fixedSize()

      UsageSparkline(values: spend.dailyCost, tone: card.tone)
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, 14)
    .cardHairline()
  }
}

struct UsageProviderTile: View {
  let provider: String
  let size: CGFloat

  var body: some View {
    ProviderMark(provider: provider, size: size * 0.6)
      .frame(width: size, height: size)
      .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: size * 0.28, style: .continuous))
      .accessibilityHidden(true)
  }
}

private struct UsageCardStyle: ButtonStyle {
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .overlay {
        RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous)
          .strokeBorder(Palette.text.opacity(hovering ? 0.16 : 0))
          .animation(DeskMotion.hover, value: hovering)
      }
      .scaleEffect(configuration.isPressed ? 0.995 : 1)
      .onHover { hovering = $0 }
      .pointerStyle(.link)
  }
}
