package io.github.cdysunny.nexttodo;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(android.os.Bundle state) {
        registerPlugin(AppUpdates.class);
        registerPlugin(DeskWidget.class);
        super.onCreate(state);
    }
}
