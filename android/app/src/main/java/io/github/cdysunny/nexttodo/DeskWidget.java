package io.github.cdysunny.nexttodo;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.*;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.*;
import java.util.*;
import java.text.SimpleDateFormat;

@CapacitorPlugin(name="DeskWidget")
public class DeskWidget extends Plugin {
    private static final String ACTION = "io.github.cdysunny.nexttodo.WIDGET";
    public static class Next extends Provider {}
    public static class Today extends Provider {}
    public static class Agenda extends Provider {}

    @Override public void load() {
        handleOnNewIntent(getActivity().getIntent());
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        if (intent != null && ACTION.equals(intent.getAction())) {
            JSObject event = new JSObject();
            event.put("target", intent.getStringExtra("target"));
            notifyListeners("navigate", event, true);
        }
    }

    @PluginMethod public void update(PluginCall call) {
        Context c = getContext();
        String json = call.getString("json","");
        if (!c.getSharedPreferences("desk",0).edit().putString("snapshot",json).commit()) {
            call.reject("storage");
            return;
        }
        for (Provider p : new Provider[]{new Next(),new Today(),new Agenda()}) p.render(c);
        call.resolve();
    }

    private static PendingIntent open(Context c, boolean tasks) {
        Intent intent = new Intent(c,MainActivity.class).setAction(ACTION)
            .putExtra("target",tasks ? "tasks":"courses");
        return PendingIntent.getActivity(c,tasks ? 1:0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }

    public static class Provider extends AppWidgetProvider {
        @Override public void onReceive(Context c, Intent intent) {
            super.onReceive(c,intent);
            render(c);
        }

        void render(Context c) {
            AppWidgetManager manager = AppWidgetManager.getInstance(c);
            int[] ids = manager.getAppWidgetIds(new ComponentName(c,getClass()));
            AlarmManager alarms = c.getSystemService(AlarmManager.class);
            PendingIntent tick = PendingIntent.getBroadcast(c,0,new Intent(c,getClass()).setAction("desk.tick"),PendingIntent.FLAG_IMMUTABLE);
            String json = c.getSharedPreferences("desk",0).getString("snapshot","");
            if (ids.length==0 || json.isEmpty()) alarms.cancel(tick);
            if (ids.length==0) return;
            RemoteViews views = new RemoteViews(c.getPackageName(),R.layout.desk);
            views.setOnClickPendingIntent(R.id.desk_root,open(c,false));
            views.setTextViewText(R.id.desk_courses,"请登录并在个人主页开启桌面显示");
            views.setViewVisibility(R.id.desk_tasks,View.GONE);
            views.setViewVisibility(R.id.desk_clock,View.GONE);
            if (!json.isEmpty()) try {
                JSONObject data = new JSONObject(json);
                JSONArray courses = data.getJSONArray("courses");
                long now = System.currentTimeMillis();
                TimeZone zone = TimeZone.getTimeZone("Asia/Shanghai");
                Calendar midnight = Calendar.getInstance(zone);
                midnight.setTimeInMillis(now);
                midnight.add(Calendar.DAY_OF_YEAR,1);
                midnight.set(Calendar.HOUR_OF_DAY,0);
                midnight.set(Calendar.MINUTE,0);
                midnight.set(Calendar.SECOND,0);
                midnight.set(Calendar.MILLISECOND,0);
                long tomorrow = midnight.getTimeInMillis(), refresh = tomorrow;
                boolean small = this instanceof Next;
                SimpleDateFormat time = new SimpleDateFormat("HH:mm",Locale.CHINA);
                time.setTimeZone(zone);
                StringBuilder lines = new StringBuilder();
                views.setTextViewText(R.id.desk_title,small?"下一节课":"今日剩余课程");
                for (int i=0;i<courses.length();i++) {
                    JSONObject row = courses.getJSONObject(i);
                    long at = row.getLong("at");
                    if (at<=now) continue;
                    if (!small && at>=tomorrow) break;
                    refresh = Math.min(refresh,at);
                    if (lines.length()>0) lines.append("\n");
                    if (at>=tomorrow) time.applyPattern("MM/dd HH:mm");
                    lines.append(time.format(new Date(at))).append(small?"\n":"  ")
                        .append(row.getString("title")).append(" · ").append(row.getString("place"));
                    if (small) {
                        views.setViewVisibility(R.id.desk_clock,View.VISIBLE);
                        views.setChronometerCountDown(R.id.desk_clock,true);
                        views.setChronometer(R.id.desk_clock,SystemClock.elapsedRealtime()+at-now,"还有 %s",true);
                        break;
                    }
                }
                views.setTextViewText(R.id.desk_courses,lines.length()==0?"暂无后续课程":lines.toString());
                if (this instanceof Agenda) {
                    String tasks="待办已完成 "+data.getInt("done")+" / "+data.getInt("total");
                    JSONArray important=data.getJSONArray("important");
                    for(int i=0;i<important.length();i++) tasks+="\n☆ "+important.getString(i);
                    views.setTextViewText(R.id.desk_tasks,tasks);
                    views.setViewVisibility(R.id.desk_tasks,View.VISIBLE);
                    views.setOnClickPendingIntent(R.id.desk_tasks,open(c,true));
                }
                alarms.set(AlarmManager.RTC,refresh,tick);
            } catch (JSONException ignored) {
                views.setTextViewText(R.id.desk_courses,"请打开应用重新同步");
            }
            manager.updateAppWidget(ids,views);
        }
    }
}
