import SwiftUI
import VisorKit

struct UsageProviderCards: View {
  let cards: [UsageCard]
  let reading: Bool
  let days: Int
  let open: (String) -> Void
  @AppStorage("usage.cardShapes") private var remembered = Data()

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(alignment: .firstTextBaseline) {
        Text("Providers").font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.md)
        if !cards.isEmpty {
          Text("Click one for its spend, tokens and models").font(.system(size: 13)).foregroundStyle(Palette.dim)
        }
      }
      .padding(.top, Space.sm)

      if reading {
        UsageColumns(count: shapes.count, least: 480) {
          ForEach(Array(shapes.enumerated()), id: \.offset) { index, shape in UsageCardBone(shape: shape, index: index)
          }
        }
      } else if cards.isEmpty {
        UsageNote(text: "Visor can't read any account's limits or spend right now.")
      } else {
        UsageColumns(count: cards.count, least: 480) {
          ForEach(cards) { card in UsageProviderCard(card: card, days: days) { open(card.provider) } }
        }
        .onChange(of: cards.map(UsageCardShape.init), initial: true) { _, next in
          remembered = (try? JSONEncoder().encode(next)) ?? remembered
        }
      }
    }
  }

  private var shapes: [UsageCardShape] {
    (try? JSONDecoder().decode([UsageCardShape].self, from: remembered)) ?? UsageCardShape.standard
  }
}

struct UsageCardShape: Codable, Equatable {
  static let standard = [
    UsageCardShape(windows: 3, banked: false, spend: true), UsageCardShape(windows: 2, banked: false, spend: true),
  ]

  let windows: Int
  let banked: Bool
  let spend: Bool
}

extension UsageCardShape {
  init(_ card: UsageCard) {
    windows = card.usage?.account?.limits?.count ?? 0
    banked = card.usage?.account?.banked != nil
    spend = card.spend != nil
  }
}

private struct UsageCardBone: View {
  let shape: UsageCardShape
  let index: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: Space.md) {
        HStack(spacing: Space.sm) {
          RoundedRectangle(cornerRadius: 8).fill(Palette.text.opacity(0.06)).frame(width: 28, height: 28)
          Text(index == 0 ? "Anthropic" : "Codex").font(.system(size: 16, weight: .semibold))
          Spacer(minLength: Space.sm)
          Text("Details").font(.system(size: 14, weight: .medium))
        }

        VStack(alignment: .leading, spacing: 14) {
          ForEach(0..<shape.windows, id: \.self) { window in
            VStack(alignment: .leading, spacing: 5) {
              HStack(spacing: 10) {
                Text(window == 0 ? "5-hour" : "Weekly").font(.system(size: 14)).frame(width: 144, alignment: .leading)
                SegmentedBar(fraction: 0, tint: Palette.border)
                Text("00%").font(.mono(14, weight: .medium)).frame(width: 56, alignment: .trailing)
              }
              .frame(minHeight: 21)
              Text("Resets Mon 3:25 PM").font(.system(size: 13)).frame(minHeight: 20)
            }
          }

          if shape.banked { Text("↻ 2 banked resets · expires Oct 30, 3:25 PM").font(.mono(13)) }
        }
      }
      .padding(.horizontal, Space.lg)
      .padding(.top, 18)
      .padding(.bottom, Space.md)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)

      if shape.spend {
        HStack(spacing: Space.lg) {
          VStack(alignment: .leading, spacing: Space.xxs) {
            Text("$000.00").font(.mono(18, weight: .bold))
            Text("00M tokens · 30 days").font(.system(size: 12))
          }
          RoundedRectangle(cornerRadius: 6).fill(Palette.text.opacity(0.06)).frame(height: 40)
        }
        .padding(.horizontal, Space.lg)
        .padding(.vertical, 14)
        .cardHairline()
      }
    }
    .foregroundStyle(Palette.muted)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
    .ghost(index * 3, label: index == 0 ? "Reading this account's limits" : nil)
  }
}
