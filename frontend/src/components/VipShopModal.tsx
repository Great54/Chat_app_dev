import React, { useState } from 'react';
import { Modal, Text, View, Button } from 'react-native';
import { useAuth } from '@/src/contexts/AuthContext';
import { VIP_STYLES } from '@/src/utils/vip';
import VipProSettingsModal from './VipProSettingsModal';
import { canCustomizeVipPro } from '@/src/utils/vipProCustomization';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function VipShopModal({ visible, onClose }: Props) {
  const { user } = useAuth();
  const [settings, setSettings] = useState(false);
  return (
    <Modal visible={visible} transparent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#100920aa' }}>
        <View style={{ padding: 24, borderRadius: 20, backgroundColor: 'white', gap: 16 }}>
          <Text style={{ fontSize: 22, fontWeight: '700' }}>Memberships</Text>
          {user?.vipTier && <Text>{VIP_STYLES[user.vipTier]?.name}</Text>}
          <Text>Coming soon</Text>
          {canCustomizeVipPro(user?.vipTier) &&
            <Button title="Customize membership" onPress={() => setSettings(true)} />}
          <Button title="Close" onPress={onClose} />
        </View>
      </View>
      <VipProSettingsModal visible={settings} onClose={() => setSettings(false)} />
    </Modal>
  );
}
