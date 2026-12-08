import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { joinTable } from '../../components/Online';
import { ONLINE } from '../../lib/online/config';
import { colors } from '../../theme';

/** An invite to an online table (a link: see `inviteTo`): the home screen, then the table. */
export default function JoinScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  useEffect(() => {
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
    // Once that's there.
    if (ONLINE && code) setTimeout(() => void joinTable(code), 600);
  }, [code]);
  return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
}
