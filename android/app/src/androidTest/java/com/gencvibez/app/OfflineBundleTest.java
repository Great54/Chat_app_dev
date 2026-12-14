package com.gencvibez.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.util.Scanner;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class OfflineBundleTest {
    @Test
    public void appLoadsBundledEntryAndArtwork() throws Exception {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("com.gencvibez.app", app.getPackageName());

        try (InputStream config = app.getAssets().open("capacitor.config.json");
             Scanner configText = new Scanner(config, "UTF-8").useDelimiter("\\A")) {
            JSONObject settings = new JSONObject(configText.next());
            JSONObject server = settings.optJSONObject("server");
            assertFalse(server != null && server.has("url"));
        }

        for (String file : new String[] {
                "public/index.html",
                "public/cards/court-atlas.jpg",
                "public/public/avatars/default-1-panda.png",
        }) {
            try (InputStream asset = app.getAssets().open(file)) {
                assertTrue(file + " must have bundled content", asset.read() >= 0);
            }
        }
    }
}
