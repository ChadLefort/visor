import SwiftUI
import VisorKit

extension NeedRow {
  var headline: Text {
    let action = needAction.map { Text("\($0) ").fontWeight(.semibold) } ?? Text(verbatim: "")

    return Text("\(action)\(title)")
  }
}
