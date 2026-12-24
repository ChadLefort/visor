import SwiftUI

enum ContainerColumn: String {
  case name = "Name"
  case host = "Host"
  case status = "Status"
  case image = "Image"
  case ports = "Ports"
  case cpu = "CPU"
  case memory = "Memory"
  case network = "Network"

  fileprivate var least: CGFloat? {
    switch self {
    case .name: 110
    case .image: 80
    default: nil
    }
  }

  fileprivate func ideal(roomy: Bool) -> CGFloat {
    switch self {
    case .name: roomy ? 170 : 120
    case .host: 76
    case .status: roomy ? 150 : 128
    case .image: 96
    case .ports: 56
    case .cpu: roomy ? 125 : 85
    case .memory: 66
    case .network: roomy ? 156 : 160
    }
  }
}

struct ContainerColumns: Equatable {
  struct Sized: Equatable, Identifiable {
    let column: ContainerColumn
    let width: CGFloat

    var id: ContainerColumn { column }
  }

  static let gap: CGFloat = 17
  static let inset: CGFloat = 16
  private static let portsRoom: CGFloat = 1120
  private static let detailRoom: CGFloat = 820
  private static let hostRoom: CGFloat = 600

  let sized: [Sized]

  init(width: CGFloat, showsHost: Bool) {
    let roomy = width >= Self.portsRoom
    var columns = [ContainerColumn.name]

    if showsHost, width >= Self.hostRoom { columns.append(.host) }

    if width >= Self.detailRoom { columns += [.status, .image] }

    if roomy { columns.append(.ports) }

    columns += [.cpu, .memory, .network]

    let taken = columns.map { $0.ideal(roomy: roomy) }.reduce(0, +) + Self.gap * CGFloat(columns.count - 1)
    let share = (width - Self.inset * 2 - taken) / CGFloat(columns.count { $0.least != nil })

    sized = columns.map { column in
      let ideal = column.ideal(roomy: roomy)

      return Sized(column: column, width: column.least.map { max($0, ideal + share) } ?? ideal)
    }
  }
}
