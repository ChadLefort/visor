package com.visor.frame.ui

import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.TextView
import com.visor.frame.data.LinkedInstance

fun Ui.instanceBadge(instance: LinkedInstance, small: Boolean = false): View {
  val badge = layer()
  badge.minimumWidth = px(if (small) 22 else 36)
  badge.minimumHeight = badge.minimumWidth
  badge.background = shape(instance.color, if (small) 5f else 8f)
  val mark = instance.icon?.let { name -> IconView(context, name, pxf(if (small) 14f else 22f)).apply { color = instance.ink } }
    ?: TextView(context).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_DIP, textSize(if (small) 13f else 18f))
      typeface = font(600)
      includeFontPadding = false
      setTextColor(instance.ink)
      text = instance.name.substring(0, instance.name.offsetByCodePoints(0, 1)).uppercase()
    }
  badge.addView(mark, frame(wrap(), wrap(), Gravity.CENTER))
  return badge
}
